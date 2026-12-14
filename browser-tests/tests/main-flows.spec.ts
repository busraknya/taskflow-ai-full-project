import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { linkFromEmail } from './mailpit';

/**
 * The main user flows in a real browser, in order, on an empty server:
 * first account with the setup code, a board, an invitation by email,
 * a read-only viewer, a password reset by email, sign-out, CSV export,
 * handing over ownership and leaving, deleting an account, deleting the
 * workspace, and the not-found page.
 */
test.describe.configure({ mode: 'serial' });

const SETUP_CODE = process.env.SETUP_CODE ?? '';
const PASSWORD = 'Password123';
const OWNER = 'owner@example.test';
const MEMBER = 'member@example.test';
const VIEWER = 'viewer@example.test';
const SLUG = 'browser-team';

async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** Signs in and waits until the app has left the sign-in page. */
async function signedIn(browser: Browser, email: string, password = PASSWORD) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email, password);
  await expect(page).not.toHaveURL(/\/login/);
  return page;
}

async function ownerPage(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, OWNER);
  await expect(page).not.toHaveURL(/\/login/);
  return page;
}

/** Invites `email` from the Members page and returns the link shown to the inviter. */
async function invite(page: Page, email: string, role: 'Member' | 'Viewer') {
  await page.goto(`/w/${SLUG}/members`);
  // The member list below has its own role selects; use the invite form only.
  const form = page.locator('form').filter({ hasText: 'Invite someone' });
  await form.getByLabel('Email', { exact: true }).fill(email);
  await form.getByLabel('Role', { exact: true }).selectOption({ label: role });
  await form.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByRole('status')).toContainText(email);
  return page.locator('#invite-link').inputValue();
}

/** A new person opens the invitation, signs up from the sign-in page and joins. */
async function joinAsNewPerson(browser: Browser, link: string, email: string, name: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(link);
  await page.getByRole('button', { name: 'Accept invitation' }).click();
  // Not signed in: sign-in must offer sign-up to the invited person.
  await expect(page).toHaveURL(/\/login/);
  await page.getByRole('link', { name: 'Create an account' }).click();
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue(email);
  await expect(page.getByLabel('Setup code')).toHaveCount(0);
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // The click on "Accept" is remembered: no second click is needed.
  await expect(page).toHaveURL(new RegExp(`/w/${SLUG}`));
  return page;
}

test('the first account needs the setup code from .env', async ({ page }) => {
  expect(SETUP_CODE, 'set SETUP_CODE to the value the stack was started with').not.toBe('');
  await page.goto('/register');
  await page.getByLabel('Full name').fill('Olivia Owner');
  await page.getByLabel('Email', { exact: true }).fill(OWNER);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Setup code').fill('not-the-code-123456');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(/setup code is not correct/i)).toBeVisible();

  await page.getByLabel('Setup code').fill(SETUP_CODE);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/login/);
  await signIn(page, OWNER);
  await expect(page).toHaveURL(/\/workspaces/);
});

test('the owner creates a workspace, a project and a task, and moves the task', async ({ browser }) => {
  const page = await ownerPage(browser);
  await page.goto('/workspaces');
  await page.getByRole('button', { name: 'New workspace' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Browser Team');
  await page.getByLabel('URL').fill(SLUG);
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${SLUG}`));

  await page.getByRole('button', { name: 'Create a project' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Website');
  await page.getByRole('button', { name: 'Create project' }).click();

  await page.getByRole('button', { name: 'New task' }).click();
  await page.getByLabel('Title').fill('Write the launch post');
  await page.getByRole('button', { name: 'Create task' }).click();

  const todo = page.getByRole('region', { name: 'To do' });
  const card = todo.getByRole('article').filter({ hasText: 'Write the launch post' });
  await expect(card).toBeVisible();
  await card.hover();
  await card.getByRole('button', { name: 'Move to In progress' }).click();
  await expect(
    page.getByRole('region', { name: 'In progress' }).getByRole('article').filter({ hasText: 'Write the launch post' }),
  ).toBeVisible();
});

test('an invited person signs up from the invitation email and joins with one click', async ({ browser }) => {
  const owner = await ownerPage(browser);
  await invite(owner, MEMBER, 'Member');
  const link = await linkFromEmail(MEMBER, '/invite#');
  const member = await joinAsNewPerson(browser, link, MEMBER, 'Mia Member');
  await expect(member.getByRole('button', { name: 'New task' })).toBeVisible();
});

test('a viewer can read the board but not change it', async ({ browser }) => {
  const owner = await ownerPage(browser);
  // The inviter can always share the link shown on screen.
  const link = await invite(owner, VIEWER, 'Viewer');
  const viewer = await joinAsNewPerson(browser, link, VIEWER, 'Vera Viewer');
  await expect(viewer.getByRole('article').filter({ hasText: 'Write the launch post' })).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'New task' })).toHaveCount(0);
  await expect(viewer.getByRole('button', { name: /^Move to / })).toHaveCount(0);
});

test('a password is reset through the emailed link', async ({ page }) => {
  await page.goto('/forgot-password');
  await page.getByLabel('Email', { exact: true }).fill(MEMBER);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  const link = await linkFromEmail(MEMBER, '/reset-password#');

  await page.goto(link);
  await page.getByLabel('New password').fill('NewPassword456');
  await page.getByRole('button', { name: 'Set new password' }).click();
  await expect(page.getByRole('status')).toBeVisible();

  await signIn(page, MEMBER, PASSWORD);
  await expect(page.getByRole('alert')).toBeVisible();
  await signIn(page, MEMBER, 'NewPassword456');
  await expect(page).not.toHaveURL(/\/login/);
});

test('signing out ends the session', async ({ browser }) => {
  const page = await ownerPage(browser);
  await page.goto(`/w/${SLUG}`);
  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto(`/w/${SLUG}`);
  await expect(page).toHaveURL(/\/login/);
});

/** Clicks the confirm button of the in-app confirmation dialog. */
async function confirmDialog(page: Page, label: string) {
  // The confirmation opens on top of any other dialog (for example settings).
  await page.getByRole('dialog').last().getByRole('button', { name: label, exact: true }).click();
}

test('every member can export the tasks as CSV', async ({ browser }) => {
  const page = await signedIn(browser, VIEWER);
  await page.goto(`/w/${SLUG}/settings`);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^taskflow-tasks-.*\.csv$/);
  const text = readFileSync(await file.path(), 'utf8');
  expect(text).toContain('Project,Title,Description,Status');
  expect(text).toContain('Write the launch post');
});

test('the owner hands ownership to a member and can then leave', async ({ browser }) => {
  const owner = await ownerPage(browser);
  await owner.goto(`/w/${SLUG}/members`);
  const mia = owner.getByRole('listitem').filter({ hasText: MEMBER });
  await mia.getByRole('button', { name: 'Make owner' }).click();
  await confirmDialog(owner, 'Transfer ownership');
  await expect(mia.getByText('Owner', { exact: true })).toBeVisible();

  await owner.goto(`/w/${SLUG}/settings`);
  await owner.getByRole('button', { name: 'Leave workspace' }).click();
  await confirmDialog(owner, 'Leave workspace');
  await expect(owner).toHaveURL(/\/workspaces/);
  await expect(owner.getByText('Browser Team')).toHaveCount(0);
});

test('a person deletes their own account', async ({ browser }) => {
  const page = await signedIn(browser, VIEWER);
  await page.getByRole('button', { name: 'Account settings' }).first().click();
  await page.getByRole('tab', { name: 'Password & account' }).click();
  await page.getByLabel('Password to confirm').fill(PASSWORD);
  await page.getByRole('button', { name: 'Delete account' }).click();
  await confirmDialog(page, 'Delete my account');
  await expect(page).toHaveURL(/\/login/);
  await signIn(page, VIEWER);
  await expect(page.getByRole('alert')).toBeVisible();
});

test('the owner deletes the workspace after typing its name', async ({ browser }) => {
  const page = await signedIn(browser, MEMBER, 'NewPassword456');
  await page.goto(`/w/${SLUG}/settings`);
  const remove = page.getByRole('button', { name: 'Delete workspace' });
  await expect(remove).toBeDisabled();
  await page.getByLabel('Type "Browser Team" to confirm').fill('Browser Team');
  await remove.click();
  await expect(page).toHaveURL(/\/workspaces/);
  await page.goto(`/w/${SLUG}`);
  await expect(page.getByText('Browser Team')).toHaveCount(0);
});

test('an unknown address shows the not-found page', async ({ page }) => {
  await page.goto('/this-page-does-not-exist');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to your workspaces' })).toBeVisible();
});
