/**
 * LiveKit access tokens for calls.
 *
 * The token lets the phone join exactly one room, and asks LiveKit to dispatch
 * the Lucia voice agent into that room with the call id as metadata. The agent
 * looks everything else up in the database, so no personal data travels in the
 * token.
 */
import { AccessToken, RoomAgentDispatch, RoomConfiguration } from 'livekit-server-sdk';

import { settings } from '../config';

export class VoiceNotConfigured extends Error {}

export type CallTokenArgs = { userId: string; room: string; callId: string; kind: string };

export async function callToken({ userId, room, callId, kind }: CallTokenArgs): Promise<string> {
  const s = settings();
  if (!(s.LIVEKIT_API_KEY && s.LIVEKIT_API_SECRET)) throw new VoiceNotConfigured();
  const at = new AccessToken(s.LIVEKIT_API_KEY, s.LIVEKIT_API_SECRET, {
    identity: userId,
    ttl: '10m', // only needed to join; the call itself can run longer
  });
  at.addGrant({ roomJoin: true, room, canPublish: true, canSubscribe: true, canPublishData: false });
  at.roomConfig = new RoomConfiguration({
    agents: [new RoomAgentDispatch({ agentName: s.VOICE_AGENT_NAME, metadata: JSON.stringify({ callId, kind }) })],
  });
  return at.toJwt();
}
