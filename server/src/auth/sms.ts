/**
 * OTP delivery.
 *
 * Only a console sender exists today (dev/test). A real Indian SMS or WhatsApp
 * OTP provider (DLT-registered sender ID and template, as TRAI requires) is
 * added before launch; config refuses the console sender in prod.
 */
import type { FastifyBaseLogger } from 'fastify';

export interface OtpSender {
  sendOtp(phone: string, code: string): Promise<void>;
}

export class ConsoleOtpSender implements OtpSender {
  constructor(private readonly log: Pick<FastifyBaseLogger, 'warn'>) {}

  async sendOtp(phone: string, code: string): Promise<void> {
    const masked = `${phone.slice(0, 3)}*****${phone.slice(-2)}`;
    this.log.warn(`DEV OTP for ${masked}: ${code}`);
  }
}
