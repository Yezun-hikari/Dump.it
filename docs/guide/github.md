# GitHub

Read and answer GitHub issues in Dump.it, and turn them into tasks. Everybody connects their own GitHub account.

This section needs a connection to the server and does not work offline.

## Connect

Open **Settings → GitHub**. There are two ways:

- **Connect with GitHub:** press the button, open the page of GitHub and enter the code that is shown. The button only works if the admin has [set it up](../SELF-HOSTING.md#github).
- **Personal access token:** create a token on GitHub and paste it. This always works.

The button asks for access to all repositories you can use, including private ones, for reading and writing. GitHub offers these apps nothing narrower that covers private issues. If you want to allow less, use a fine-grained token.

| Token | Settings on GitHub | Limits |
|---|---|---|
| [Classic](https://github.com/settings/tokens/new) | scope `repo` | none, but as much access as the button |
| [Fine-grained](https://github.com/settings/personal-access-tokens/new) | choose the repositories, then **Issues** and **Pull requests**: read and write | no unread messages. Only repositories of one owner. No replies in public repositories where you are not a member, and no access where you are an outside collaborator |

When a personal access token expires, create a new one and connect again.

### Repositories of an organisation

If they are missing or refuse your changes, the organisation may have to allow the access:

- An owner approves the app or the fine-grained token.
- With single sign-on, a classic token must be [authorised for the organisation](https://docs.github.com/en/enterprise-cloud@latest/authentication/authenticating-with-single-sign-on/authorizing-a-personal-access-token-for-use-with-single-sign-on). After using the button, sign in to the organisation on GitHub and connect again.

## Find issues

The section **GitHub** in the sidebar contains:

| Entry | Shows |
|---|---|
| Assigned to me | issues assigned to you |
| Mentioned | issues that mention you |
| Created by me | issues you opened |
| Pull requests | pull requests you take part in or are asked to review |
| Unread | your unread GitHub notifications about issues and pull requests |
| Repositories | the issues or pull requests of one repository. Choose up to 30 under **Settings → GitHub** |

The number next to **Unread** is the only notice: Dump.it sends no push messages or e-mails for GitHub notifications. Opening an entry from this list marks it as read on GitHub too.

## Work on issues

- Reply, and mention people with `@`; names are suggested
- Edit and delete your own comments
- React with an emoji
- Close as completed or as not planned, and reopen
- Set labels and assign people
- Open new issues

What you may do depends on your rights in the repository. In pull requests you can read the conversation, reply and react. Diffs, reviews and merging stay on GitHub.

Descriptions and comments look like on GitHub: tables, task lists, alerts, coloured code, sections to open, and links to people, issues and commits. The preview while writing also comes from GitHub. Diagrams and formulas appear as their source, videos as links.

Images are loaded directly from GitHub, which sees your IP address when you open a text with images, as on its own website. Images that GitHub does not deliver itself appear as links.

## Issues as tasks

**Add as task** creates a task that is linked to the issue. When the issue is closed, for whatever reason, the task is completed. Dump.it checks this every five minutes. The other way round nothing happens: completing the task leaves the issue open. If the task is in a shared project, the others are told as usual that it was completed.

## Disconnect

Disconnecting under **Settings → GitHub** deletes the token from Dump.it. Linked tasks stay, but are no longer completed by themselves until you connect the same GitHub account again. The token remains valid on GitHub until you revoke it there: under [Applications](https://github.com/settings/applications) if you used the button, otherwise under [Tokens](https://github.com/settings/tokens).
