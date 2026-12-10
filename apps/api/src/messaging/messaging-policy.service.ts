import { HttpStatus } from "@nestjs/common";
import {
  conversationParticipants,
  conversations,
  privacySettings,
  userAgeState,
  users,
} from "@retro-social/db";
import { and, eq, inArray, type DbHandle } from "@retro-social/db/client";
import { AuthApiError } from "../auth/auth.errors.js";
import { ProfileVisibilityPolicyService } from "../profiles/profile-visibility.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";

export type DirectContactChannel = "private_mail" | "direct_im";

export interface DirectContactDecision {
  allowed: boolean;
  requiresRequest: boolean;
  reasonCode:
    | "allowed"
    | "requires_request"
    | "self_target"
    | "target_unavailable"
    | "blocked"
    | "sender_ineligible"
    | "minor_communication_restricted"
    | "privacy_restricted";
  message: string;
}

export interface ProfileContactEligibility {
  canSendPrivateMail: boolean;
  canStartInstantMessage: boolean;
  canInviteToGroup: boolean;
  canInviteToCommunity: boolean;
  restrictionReasonCode: string | null;
}

/**
 * Central Phase 8 Messaging, Group Chat & Community Communication Policy Engine.
 *
 * Strict enforcement precedence (never bypassable by client or user preferences):
 * 1. Platform account status, verified email & AccountEnforcementService capabilities
 * 2. Bidirectional user blocks (`app.user_blocks`)
 * 3. Server-side age assurance (`computeEffectiveAgePermissions` — fail-closed for
 *    underage, unresolved, minor_16_17, and self-declared/unverified adult claims!)
 * 4. Recipient privacy settings (`private_mail_policy`, `instant_message_policy`,
 *    `message_request_policy`, `group_chat_invite_policy`, `community_invite_policy`)
 */
export class MessagingPolicyService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly profileVisibility: ProfileVisibilityPolicyService,
    private readonly enforcementService: AccountEnforcementService,
  ) {}

  async isBlockedBetween(userA: string, userB: string): Promise<boolean> {
    return this.profileVisibility.isBlockedBetween(userA, userB);
  }

  async assertMessagingAccountEligible(
    userId: string,
    capability: "messaging" | "groups" | "realtime_connections",
    now: Date = new Date(),
  ): Promise<{ isVerifiedAdult: boolean; isMinorOrUnverified: boolean; ageBand: string }> {
    const [u] = await this.dbHandle.db
      .select({
        id: users.id,
        accountStatus: users.accountStatus,
        emailVerifiedAt: users.emailVerifiedAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!u || (u.accountStatus !== "active" && u.accountStatus !== "restricted")) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "ACCOUNT_NOT_ELIGIBLE",
        message: "Your account is not eligible for messaging or community interactions.",
      });
    }
    if (!u.emailVerifiedAt) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "EMAIL_VERIFICATION_REQUIRED",
        message: "Verify your email address before using messaging or communities.",
      });
    }

    await this.enforcementService.assertCapabilityAllowed(userId, capability, now);

    const eff = await this.profileVisibility.getEffectivePrivacy(userId, now);
    if (!eff.ageEvaluated || eff.ageEvaluated.ageEligibility !== "eligible_16_plus") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "AGE_ELIGIBILITY_REQUIRED",
        message: "Age eligibility could not be verified for communication features.",
      });
    }

    const isVerifiedAdult =
      eff.ageEvaluated.ageBand === "adult" &&
      eff.ageEffective.allowAdultCapabilities === true &&
      !eff.isMinorOrUnverified;

    return {
      isVerifiedAdult,
      isMinorOrUnverified: eff.isMinorOrUnverified || !isVerifiedAdult,
      ageBand: eff.ageEvaluated.ageBand,
    };
  }

  private async getUserAgeAndPrivacy(userId: string, now: Date) {
    const [u] = await this.dbHandle.db
      .select({
        id: users.id,
        accountStatus: users.accountStatus,
        emailVerifiedAt: users.emailVerifiedAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!u || (u.accountStatus !== "active" && u.accountStatus !== "restricted")) {
      return null;
    }

    const [priv] = await this.dbHandle.db
      .select()
      .from(privacySettings)
      .where(eq(privacySettings.userId, userId))
      .limit(1);

    const eff = await this.profileVisibility.getEffectivePrivacy(userId, now);
    const [ageRow] = await this.dbHandle.db
      .select({
        ageBand: userAgeState.ageBand,
        ageAssuranceStatus: userAgeState.ageAssuranceStatus,
        manualAgeLock: userAgeState.manualAgeLock,
      })
      .from(userAgeState)
      .where(eq(userAgeState.userId, userId))
      .limit(1);

    const isMinor = eff.ageEvaluated?.ageBand === "minor_16_17";
    const isUnknownOrUnderage =
      !eff.ageEvaluated ||
      eff.ageEvaluated.ageEligibility !== "eligible_16_plus" ||
      eff.ageEvaluated.ageBand === "unknown" ||
      eff.ageEvaluated.ageBand === "underage";
    const isVerifiedAdult =
      eff.ageEvaluated?.ageBand === "adult" &&
      ageRow?.ageAssuranceStatus === "verified" &&
      !ageRow?.manualAgeLock &&
      eff.ageEffective.allowAdultCapabilities;
    const isAdultBand = eff.ageEvaluated?.ageBand === "adult";

    return {
      user: u,
      priv: priv ?? null,
      eff,
      isMinor,
      isUnknownOrUnderage,
      isVerifiedAdult,
      isAdultBand,
    };
  }

  /**
   * Evaluates whether `senderId` may initiate or send a direct private mail or instant message
   * to `recipientId`, strictly enforcing age safety, blocks, and recipient privacy preferences.
   */
  async evaluateDirectContact(
    senderId: string,
    recipientId: string,
    channel: DirectContactChannel,
    now: Date = new Date(),
  ): Promise<DirectContactDecision> {
    if (senderId === recipientId) {
      return {
        allowed: false,
        requiresRequest: false,
        reasonCode: "self_target",
        message: "You cannot message yourself.",
      };
    }

    const blocked = await this.profileVisibility.isBlockedBetween(senderId, recipientId);
    if (blocked) {
      return {
        allowed: false,
        requiresRequest: false,
        reasonCode: "blocked",
        message: "You cannot communicate with this account.",
      };
    }

    const [senderState, recipientState] = await Promise.all([
      this.getUserAgeAndPrivacy(senderId, now),
      this.getUserAgeAndPrivacy(recipientId, now),
    ]);

    if (!senderState || senderState.isUnknownOrUnderage) {
      return {
        allowed: false,
        requiresRequest: false,
        reasonCode: "sender_ineligible",
        message: "Your account is not eligible for direct messaging.",
      };
    }
    if (!recipientState || recipientState.isUnknownOrUnderage) {
      return {
        allowed: false,
        requiresRequest: false,
        reasonCode: "target_unavailable",
        message: "This recipient cannot receive messages.",
      };
    }

    const areFriends = await this.profileVisibility.areFriends(senderId, recipientId);

    // Child safety & MSG-ADULT-MINOR fail-closed boundary:
    // - Self-declared adults are NEVER treated as verified adults.
    // - No adult <-> minor unsolicited or non-friend direct messaging (and no adult -> minor DM
    //   at all until MSG-ADULT-MINOR policy is formally approved!).
    if (
      (senderState.isAdultBand && recipientState.isMinor) ||
      (recipientState.isAdultBand && senderState.isMinor)
    ) {
      return {
        allowed: false,
        requiresRequest: false,
        reasonCode: "minor_communication_restricted",
        message:
          "Direct messaging between adult and minor accounts is restricted by safety policy.",
      };
    }

    // Minors may only message mutual minor friends (no unsolicited non-friend requests)
    if (recipientState.isMinor || senderState.isMinor) {
      if (!areFriends) {
        return {
          allowed: false,
          requiresRequest: false,
          reasonCode: "minor_communication_restricted",
          message: "Messaging is restricted to approved mutual friends.",
        };
      }
    }

    // Recipient privacy settings
    const policy =
      channel === "private_mail"
        ? (recipientState.priv?.privateMailPolicy ?? "friends_only")
        : (recipientState.priv?.instantMessagePolicy ?? "friends_only");
    const requestPolicy = recipientState.priv?.messageRequestPolicy ?? "none";

    if (policy === "none") {
      return {
        allowed: false,
        requiresRequest: false,
        reasonCode: "privacy_restricted",
        message: "This member is not accepting messages at this time.",
      };
    }

    if (policy === "everyone") {
      // Unverified adult recipients still require friendship to avoid unassured-age exposure
      if (!recipientState.isVerifiedAdult && !areFriends) {
        return {
          allowed: false,
          requiresRequest: false,
          reasonCode: "privacy_restricted",
          message: "This member only accepts messages from friends.",
        };
      }
      return {
        allowed: true,
        requiresRequest: false,
        reasonCode: "allowed",
        message: "Allowed",
      };
    }

    // policy === "friends_only"
    if (areFriends) {
      return {
        allowed: true,
        requiresRequest: false,
        reasonCode: "allowed",
        message: "Allowed",
      };
    }

    // Evaluate message request eligibility strictly for verified adults
    if (recipientState.isVerifiedAdult && senderState.isVerifiedAdult) {
      if (requestPolicy === "everyone") {
        return {
          allowed: true,
          requiresRequest: true,
          reasonCode: "requires_request",
          message: "Will be delivered as a message request.",
        };
      }
      if (requestPolicy === "friends_of_friends") {
        const mutual = await this.profileVisibility.hasMutualFriends(senderId, recipientId);
        if (mutual) {
          return {
            allowed: true,
            requiresRequest: true,
            reasonCode: "requires_request",
            message: "Will be delivered as a message request.",
          };
        }
      }
    }

    return {
      allowed: false,
      requiresRequest: false,
      reasonCode: "privacy_restricted",
      message: "This member only accepts messages from friends.",
    };
  }

  /**
   * Evaluates whether `inviterId` may invite `inviteeId` to a group chat or community,
   * preventing groups/communities from becoming an indirect bypass around adult/minor or block rules.
   */
  async evaluateInviteEligibility(
    inviterId: string,
    inviteeId: string,
    kind: "group_chat" | "community",
    options?: { existingMemberIds?: readonly string[]; isPrivateSpace?: boolean },
    now: Date = new Date(),
  ): Promise<{ allowed: boolean; reasonCode: string; message: string }> {
    if (inviterId === inviteeId) {
      return { allowed: false, reasonCode: "self_invite", message: "Cannot invite yourself." };
    }
    if (await this.profileVisibility.isBlockedBetween(inviterId, inviteeId)) {
      return {
        allowed: false,
        reasonCode: "blocked",
        message: "Unable to send invitation to this account.",
      };
    }

    const [inviterState, inviteeState] = await Promise.all([
      this.getUserAgeAndPrivacy(inviterId, now),
      this.getUserAgeAndPrivacy(inviteeId, now),
    ]);

    if (!inviterState || inviterState.isUnknownOrUnderage) {
      return {
        allowed: false,
        reasonCode: "inviter_ineligible",
        message: "Account not eligible to send invitations.",
      };
    }
    if (!inviteeState || inviteeState.isUnknownOrUnderage) {
      return {
        allowed: false,
        reasonCode: "target_unavailable",
        message: "Unable to send invitation to this account.",
      };
    }

    // Age safety anti-bypass: adult cannot invite a minor to a group chat or private community
    if (
      (inviterState.isAdultBand && inviteeState.isMinor) ||
      (inviterState.isMinor && inviteeState.isAdultBand)
    ) {
      return {
        allowed: false,
        reasonCode: "minor_communication_restricted",
        message: "Invitations between adult and minor accounts are restricted by safety policy.",
      };
    }

    // For group chats, ensure inviting a minor does not place them into a group with adult members
    // and vice versa (preventing indirect group-chat bypass around adult/minor separation).
    if (
      kind === "group_chat" &&
      options?.existingMemberIds &&
      options.existingMemberIds.length > 0
    ) {
      const existingAges = await this.dbHandle.db
        .select({ userId: userAgeState.userId, ageBand: userAgeState.ageBand })
        .from(userAgeState)
        .where(inArray(userAgeState.userId, [...options.existingMemberIds]));
      for (const row of existingAges) {
        if (
          (inviteeState.isMinor && row.ageBand === "adult") ||
          (inviteeState.isAdultBand && row.ageBand === "minor_16_17")
        ) {
          return {
            allowed: false,
            reasonCode: "minor_communication_restricted",
            message: "Group chat membership cannot mix adult and minor accounts.",
          };
        }
      }
    }

    const areFriends = await this.profileVisibility.areFriends(inviterId, inviteeId);
    const policy =
      kind === "group_chat"
        ? (inviteeState.priv?.groupChatInvitePolicy ?? "friends_only")
        : (inviteeState.priv?.communityInvitePolicy ?? "friends_only");

    if (policy === "none") {
      return {
        allowed: false,
        reasonCode: "privacy_restricted",
        message: "This member is not accepting invitations.",
      };
    }
    if (policy === "friends_only" && !areFriends) {
      return {
        allowed: false,
        reasonCode: "privacy_restricted",
        message: "This member only accepts invitations from friends.",
      };
    }
    if (policy === "everyone" && !inviteeState.isVerifiedAdult && !areFriends) {
      return {
        allowed: false,
        reasonCode: "privacy_restricted",
        message: "This member only accepts invitations from friends.",
      };
    }

    return { allowed: true, reasonCode: "allowed", message: "Allowed" };
  }

  /**
   * Computes permitted presence visibility of `targetUserId` for `viewerUserId`.
   * Never exposes presence or precise last-active timestamps when blocked or disallowed.
   */
  async canViewPresence(
    viewerUserId: string,
    targetUserId: string,
    now: Date = new Date(),
  ): Promise<{ canViewOnline: boolean; canViewLastActive: boolean }> {
    if (viewerUserId === targetUserId) {
      return { canViewOnline: true, canViewLastActive: true };
    }
    if (await this.profileVisibility.isBlockedBetween(viewerUserId, targetUserId)) {
      return { canViewOnline: false, canViewLastActive: false };
    }
    const target = await this.getUserAgeAndPrivacy(targetUserId, now);
    if (!target || target.isUnknownOrUnderage) {
      return { canViewOnline: false, canViewLastActive: false };
    }
    const areFriends = await this.profileVisibility.areFriends(viewerUserId, targetUserId);
    // Minors & unverified accounts only share presence with mutual friends (if opted in)
    if ((target.isMinor || !target.isVerifiedAdult) && !areFriends) {
      return { canViewOnline: false, canViewLastActive: false };
    }
    // Check shared active conversation or friendship
    let sharesConversation = areFriends;
    if (!sharesConversation) {
      const rows = await this.dbHandle.db
        .select({ cid: conversationParticipants.conversationId })
        .from(conversationParticipants)
        .innerJoin(conversations, eq(conversations.id, conversationParticipants.conversationId))
        .where(
          and(
            eq(conversationParticipants.userId, viewerUserId),
            eq(conversationParticipants.membershipStatus, "active"),
            eq(conversations.status, "active"),
          ),
        )
        .limit(50);
      if (rows.length > 0) {
        const peerMatch = await this.dbHandle.db
          .select({ cid: conversationParticipants.conversationId })
          .from(conversationParticipants)
          .where(
            and(
              inArray(
                conversationParticipants.conversationId,
                rows.map((r) => r.cid),
              ),
              eq(conversationParticipants.userId, targetUserId),
              eq(conversationParticipants.membershipStatus, "active"),
            ),
          )
          .limit(1);
        sharesConversation = peerMatch.length > 0;
      }
    }
    if (!sharesConversation) {
      return { canViewOnline: false, canViewLastActive: false };
    }

    return {
      canViewOnline: Boolean(target.eff.showOnlineStatus),
      canViewLastActive: Boolean(target.eff.showLastOnline),
    };
  }

  /**
   * Computes live eligibility flags rendered on `/u/[username]` ContactPanel so buttons
   * honestly reflect real messaging/invite permissions.
   */
  async getProfileContactEligibility(
    viewerUserId: string | null,
    targetUserId: string,
    now: Date = new Date(),
  ): Promise<ProfileContactEligibility> {
    if (!viewerUserId || viewerUserId === targetUserId) {
      return {
        canSendPrivateMail: false,
        canStartInstantMessage: false,
        canInviteToGroup: false,
        canInviteToCommunity: false,
        restrictionReasonCode: viewerUserId ? "self_target" : "unauthenticated",
      };
    }

    try {
      await this.assertMessagingAccountEligible(viewerUserId, "messaging", now);
    } catch (err) {
      return {
        canSendPrivateMail: false,
        canStartInstantMessage: false,
        canInviteToGroup: false,
        canInviteToCommunity: false,
        restrictionReasonCode: err instanceof AuthApiError ? err.code : "sender_ineligible",
      };
    }

    const [mail, im, groupInv, commInv] = await Promise.all([
      this.evaluateDirectContact(viewerUserId, targetUserId, "private_mail", now),
      this.evaluateDirectContact(viewerUserId, targetUserId, "direct_im", now),
      this.evaluateInviteEligibility(viewerUserId, targetUserId, "group_chat", undefined, now),
      this.evaluateInviteEligibility(viewerUserId, targetUserId, "community", undefined, now),
    ]);

    return {
      canSendPrivateMail: mail.allowed,
      canStartInstantMessage: im.allowed,
      canInviteToGroup: groupInv.allowed,
      canInviteToCommunity: commInv.allowed,
      restrictionReasonCode: !mail.allowed && !im.allowed ? mail.reasonCode : null,
    };
  }
}
