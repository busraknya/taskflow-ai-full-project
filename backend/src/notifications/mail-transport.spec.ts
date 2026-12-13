import {
  emailDeliveryStatus,
  recordSmtpResult,
  resetEmailWarningForTests,
  smtpSettingsProblem,
} from './mail-transport';

const smtpError = (code: string) => Object.assign(new Error('smtp'), { code });

describe('email delivery status', () => {
  const original = process.env.SMTP_HOST;
  beforeEach(() => {
    resetEmailWarningForTests();
    process.env.SMTP_HOST = 'smtp.example.com';
  });
  afterAll(() => {
    if (original === undefined) delete process.env.SMTP_HOST;
    else process.env.SMTP_HOST = original;
  });

  it('is disabled without SMTP_HOST, whatever happened before', () => {
    recordSmtpResult(smtpError('EAUTH'));
    process.env.SMTP_HOST = '';
    expect(emailDeliveryStatus()).toBe('disabled');
  });

  it('is queued until the SMTP server has refused the settings', () => {
    expect(emailDeliveryStatus()).toBe('queued');
    recordSmtpResult(smtpError('EAUTH'));
    expect(emailDeliveryStatus()).toBe('failing');
  });

  it('recovers after a successful check or send', () => {
    recordSmtpResult(smtpError('ECONNECTION'));
    recordSmtpResult('ok');
    expect(emailDeliveryStatus()).toBe('queued');
  });

  it('does not treat a refused message (for example a bad recipient) as broken settings', () => {
    recordSmtpResult(smtpError('EENVELOPE'));
    recordSmtpResult(new Error('no code'));
    expect(emailDeliveryStatus()).toBe('queued');
  });
});

describe('smtpSettingsProblem', () => {
  it('explains wrong credentials, with a hint for Gmail', () => {
    expect(smtpSettingsProblem(smtpError('EAUTH'))).toMatch(
      /username or password.*app password/,
    );
  });

  it.each(['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ETLS'])(
    'explains %s in plain words that name the setting to check',
    (code) => {
      expect(smtpSettingsProblem(smtpError(code))).toMatch(/SMTP_|port/i);
    },
  );

  it('says nothing for other errors', () => {
    expect(smtpSettingsProblem(smtpError('EENVELOPE'))).toBeNull();
    expect(smtpSettingsProblem(new Error('x'))).toBeNull();
    expect(smtpSettingsProblem('text')).toBeNull();
  });
});
