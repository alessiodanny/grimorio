// The fake sign-in provider lives with the server code (the e2e server uses it): re-exported for the tests.
export { fakeProvider } from '../../src/lib/server/auth/providers.ts';

/** The code `/auth/fake` sends back for a user: `<id>:<name>`. */
export const fakeCode = (id: string, name = '') => `${id}:${name}`;
