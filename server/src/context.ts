/**
 * What every route needs: the database and the outside services. Services are
 * created lazily from settings (Claude or the test-mode mocks, Google Play,
 * LiveKit), and tests replace any of them with fakes through buildApp().
 */
import type { FastifyBaseLogger } from 'fastify';

import { ConsoleOtpSender, type OtpSender } from './auth/sms';
import { googlePlay, verifyGoogleIdToken, type PlayClient, type PushClaims } from './billing/play';
import { razorpay, type RazorpayClient } from './billing/razorpay';
import { ClaudeCoachLLM, type CoachLLM } from './coach/llm';
import { useMockLlm } from './config';
import type { Db } from './db/client';
import { ClaudeReportWriter, type ReportWriter } from './reports/weekly';
import { MockCallAnalyzer, MockCoachLLM, MockReportWriter } from './testmode';
import { ClaudeCallAnalyzer, type CallAnalyzer } from './voice/postcall';
import { callToken, type CallTokenArgs } from './voice/tokens';

export interface Services {
  otpSender: OtpSender;
  coachLlm: () => CoachLLM;
  reportWriter: () => ReportWriter;
  callAnalyzer: () => CallAnalyzer;
  /** Google Play; throws PlayNotConfigured when no service account is set. */
  play: () => PlayClient;
  /** Verify a Google-signed OIDC token from a Pub/Sub push. */
  verifyPushToken: (token: string, audience: string) => Promise<PushClaims>;
  /** Razorpay (web checkout); throws RazorpayNotConfigured without keys. */
  razorpay: () => RazorpayClient;
  /** LiveKit token for a call; throws VoiceNotConfigured without LiveKit keys. */
  callToken: (args: CallTokenArgs) => Promise<string>;
}

export interface AppContext {
  db: Db;
  services: Services;
  log: FastifyBaseLogger;
}

export function defaultServices(log: FastifyBaseLogger): Services {
  let coach: CoachLLM | undefined;
  let writer: ReportWriter | undefined;
  return {
    otpSender: new ConsoleOtpSender(log),
    coachLlm: () => (useMockLlm() ? new MockCoachLLM() : (coach ??= new ClaudeCoachLLM(log))),
    reportWriter: () => (useMockLlm() ? new MockReportWriter() : (writer ??= new ClaudeReportWriter())),
    callAnalyzer: () => (useMockLlm() ? new MockCallAnalyzer() : new ClaudeCallAnalyzer()),
    play: googlePlay,
    verifyPushToken: verifyGoogleIdToken,
    razorpay,
    callToken,
  };
}
