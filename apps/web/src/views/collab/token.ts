/** 64 random characters for links. `crypto.randomUUID` is filled in by the app where HTTPS is missing. */
export const newToken = () => `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll('-', '');
