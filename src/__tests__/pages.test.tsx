/** The pages a new visitor goes through, rendered in the browser environment. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

import { AppRoutes } from '../App';
import { WheelPicker } from '../components/pickers';
import { api } from '../services/api';
import { coach } from '../state/hooks';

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

afterEach(() => vi.restoreAllMocks());

describe('routes', () => {
  it('sends signed-out visitors to the welcome page with the price up front', () => {
    signedOut();
    renderAt('/progress');
    expect(screen.getByRole('heading', { name: 'Lucia' })).toBeInTheDocument();
    expect(screen.getByText(/₹499\/month after a 7-day free trial/)).toBeInTheDocument();
  });

  it('signed in without consent: only the consent page', () => {
    signedOut();
    coach.signedIn = true;
    renderAt('/plan');
    expect(screen.getByRole('heading', { name: 'What we collect and why' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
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
