/** Web checkout: Razorpay opens with the server's subscription; the result is verified by the server. */
import { ApiClient, ApiError, type SubscriptionStatus, type WebCheckoutResult } from '../services/api';
import { Billing } from '../services/billing';

const status = (over: Partial<SubscriptionStatus> = {}): SubscriptionStatus => ({
  tier: 'free', paywallEnabled: true, accountTag: 'tag', productId: 'lucia_coach', status: 'none', plan: null,
  inTrial: false, autoRenewing: false, accessUntil: null, nextChargeAt: null, nextChargeInr: null,
  trialReminderAt: null, canCancel: false, manageUrl: '', testBilling: false, provider: null, webBilling: true, ...over,
});

type Opts = { key: string; subscription_id: string; prefill?: { contact?: string }; handler: (r: WebCheckoutResult) => void; modal: { ondismiss: () => void } };

function fakeCheckout(behaviour: 'pay' | 'dismiss') {
  const opened: Opts[] = [];
  class FakeRazorpay {
    constructor(private o: Opts) {
      opened.push(o);
    }
    on() {}
    open() {
      setTimeout(() => {
        if (behaviour === 'pay')
          this.o.handler({ razorpay_payment_id: 'pay_1', razorpay_subscription_id: this.o.subscription_id, razorpay_signature: 'a'.repeat(64) });
        else this.o.modal.ondismiss();
      }, 0);
    }
  }
  return { opened, load: async () => FakeRazorpay as never };
}

function fakeApi() {
  const api = new ApiClient(undefined, async () => {
    throw new TypeError('no network');
  });
  const verified: WebCheckoutResult[] = [];
  api.startWebCheckout = async (basePlanId) => ({
    keyId: 'rzp_test', subscriptionId: 'sub_1', basePlanId, priceInr: 499, trialDays: 7, firstChargeAt: new Date().toISOString(),
  });
  api.verifyWebCheckout = async (r) => {
    verified.push(r);
    return status({ tier: 'coach', status: 'trial', inTrial: true, provider: 'razorpay', plan: 'monthly' });
  };
  return { api, verified };
}

describe('web billing', () => {
  it('opens Razorpay with the subscription, then has the server verify it', async () => {
    const { api, verified } = fakeApi();
    const co = fakeCheckout('pay');
    const b = new Billing(api, co.load);
    b.phone = '+919876543210';
    await b.buy('monthly');
    expect(co.opened[0]).toMatchObject({ key: 'rzp_test', subscription_id: 'sub_1', prefill: { contact: '+919876543210' } });
    expect(verified[0].razorpay_subscription_id).toBe('sub_1');
    expect(b.isCoach).toBe(true);
    expect(b.busy).toBe(false);
    expect(b.message).toBeNull();
  });

  it('closing the payment window charges nothing and resets', async () => {
    const { api, verified } = fakeApi();
    const b = new Billing(api, fakeCheckout('dismiss').load);
    await b.buy('monthly');
    expect(verified).toHaveLength(0);
    expect(b.busy).toBe(false);
    expect(b.isCoach).toBe(false);
  });

  it('shows the server reason when checkout cannot start', async () => {
    const { api } = fakeApi();
    api.startWebCheckout = async () => {
      throw new ApiError(409, 'You already have Lucia Coach');
    };
    const b = new Billing(api, fakeCheckout('pay').load);
    await b.buy('monthly');
    expect(b.message).toBe('You already have Lucia Coach');
    expect(b.busy).toBe(false);
  });

  it('a slow confirmation is reported as "confirming", not as a failure', async () => {
    const { api } = fakeApi();
    api.verifyWebCheckout = async () => {
      throw new ApiError(502, 'Razorpay down');
    };
    const b = new Billing(api, fakeCheckout('pay').load);
    await b.buy('monthly');
    expect(b.message).toMatch(/confirming/);
  });
});
