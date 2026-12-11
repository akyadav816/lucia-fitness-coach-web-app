/** The pages a new visitor goes through, rendered in the browser environment. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

import { AppRoutes } from '../App';
import { WheelPicker } from '../components/pickers';
import { createPlan } from '../engine/planEngine';
import { api } from '../services/api';
import { coach } from '../state/hooks';
import { profile } from './planEngine.test';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

function signedOut() {
  coach.loaded = true;
  coach.signedIn = false;
  coach.consentAt = null;
  coach.profile = null;
  coach.plan = null;
}

/** Signed in, consent given, onboarded: the main app. */
function ready() {
  signedOut();
  coach.signedIn = true;
  coach.consentAt = '2026-12-01T10:00:00.000Z';
  coach.profile = profile();
  coach.plan = createPlan(profile());
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('routes', () => {
  it('sends signed-out visitors to the welcome page with the price up front', () => {
    signedOut();
    renderAt('/progress');
    expect(screen.getByRole('heading', { level: 1, name: 'A coach who calls you every day.' })).toBeInTheDocument();
    expect(screen.getByText(/₹499\/month after a 7-day free trial/)).toBeInTheDocument();
  });

  it('signed in without consent: only the consent page', () => {
    signedOut();
    coach.signedIn = true;
    renderAt('/plan');
    expect(screen.getByRole('heading', { level: 1, name: 'Your data, your choice' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Agree and continue' })).toBeDisabled();
  });
});

describe('sign-in', () => {
  it('test mode: fills a test number, sends the code and opens the code page', async () => {
    signedOut();
    vi.spyOn(api, 'getConfig').mockResolvedValue({ testMode: true, testPhones: ['+919999900001', '+919999900010'], testOtpCode: '123456' });
    const request = vi.spyOn(coach, 'requestOtp').mockResolvedValue(0);
    const user = userEvent.setup();
    renderAt('/sign-in');
    const send = screen.getByRole('button', { name: 'Send code' });
    expect(send).toBeDisabled();
    await user.click(await screen.findByText('Test mode'));
    expect(screen.getByLabelText('Mobile number')).toHaveValue('9999900001');
    await user.click(send);
    expect(request).toHaveBeenCalledWith('+919999900001');
    expect(await screen.findByText('+91 ••••• 00001')).toBeInTheDocument();
    // The number is not in the address bar.
    expect(window.location.href).not.toContain('9999900001');
  });

  it('rejects numbers that are not Indian mobiles', async () => {
    signedOut();
    vi.spyOn(api, 'getConfig').mockResolvedValue({ testMode: false });
    const user = userEvent.setup();
    renderAt('/sign-in');
    await user.type(screen.getByLabelText('Mobile number'), '1234567890');
    expect(screen.getByRole('button', { name: 'Send code' })).toBeDisabled();
  });
});

describe('wheel picker', () => {
  it('is a keyboard-operable spin button', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<WheelPicker label="Age in years" labels={['16', '17', '18']} index={1} onChange={onChange} />);
    const wheel = screen.getByRole('spinbutton', { name: 'Age in years' });
    expect(wheel).toHaveAttribute('aria-valuetext', '17');
    wheel.focus();
    await user.keyboard('{ArrowDown}');
    expect(onChange).toHaveBeenLastCalledWith(2);
    await user.keyboard('{Home}');
    expect(onChange).toHaveBeenLastCalledWith(0);
    await waitFor(() => expect(wheel).toHaveAttribute('aria-valuetext', '16'));
  });
});

describe('exercise library', () => {
  it('searches English and Hindi names and filters by category', async () => {
    ready();
    const user = userEvent.setup();
    renderAt('/library');
    const total = screen.getAllByRole('listitem').length;
    await user.type(screen.getByRole('searchbox', { name: 'Search exercises' }), 'kursi');
    expect(screen.getByRole('link', { name: /Chair squat/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Plank/ })).not.toBeInTheDocument();
    await user.clear(screen.getByRole('searchbox', { name: 'Search exercises' }));
    await user.click(screen.getByRole('button', { name: 'Core' }));
    const core = screen.getAllByRole('listitem').length;
    expect(core).toBeGreaterThan(0);
    expect(core).toBeLessThan(total);
    expect(screen.getByRole('link', { name: /Plank/ })).toBeInTheDocument();
  });
});

describe('daily call reminder', () => {
  const at = (time: string) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`2026-12-11T${time}:00`));
  };

  it('shows on Today from the call time until three hours after it', async () => {
    ready();
    at('19:30');
    vi.spyOn(api, 'getCallSettings').mockResolvedValue({ enabled: true, dailyTime: '19:00', recordConsent: false });
    renderAt('/');
    expect(await screen.findByText('Time for your check-in with Lucia')).toBeInTheDocument();
  });

  it('is hidden before the call time and when calls are off', async () => {
    ready();
    at('18:00');
    const settings = vi.spyOn(api, 'getCallSettings').mockResolvedValue({ enabled: true, dailyTime: '19:00', recordConsent: false });
    const { unmount } = renderAt('/');
    await waitFor(() => expect(settings).toHaveBeenCalled());
    expect(screen.queryByText('Time for your check-in with Lucia')).not.toBeInTheDocument();
    unmount();
    at('19:30');
    settings.mockResolvedValue({ enabled: false, dailyTime: '19:00', recordConsent: false });
    renderAt('/');
    await waitFor(() => expect(settings).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Time for your check-in with Lucia')).not.toBeInTheDocument();
  });
});
