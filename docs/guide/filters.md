# Filters

A filter is a saved question to your tasks. Create one under **Filters & labels**, or type a query into the search (<kbd>/</kbd>).

## Conditions

| Query | Finds |
|---|---|
| `today` | due today |
| `overdue` | overdue |
| `7 days` | due today and in the following six days |
| `no date` | without a date |
| `due before: next week` | due before a day. `due after:` works too |
| `deadline: 14 days` | with a deadline in the next 14 days |
| `created: today` | added today |
| `p1` | priority 1 |
| `no priority` | priority 4 |
| `#Home` | in this project |
| `##Work` | in this project and its sub-projects |
| `/Kitchen` | in sections with this name |
| `@errands` | with this label |
| `no labels` | without labels |
| `search: invoice` | with this word in the name or description |
| `assigned to: me` | assigned to you. `others` or a name works too |
| `added by: Mia` | added by a person |
| `shared` | in shared projects |
| `recurring` | repeating |
| `subtask` | sub-tasks |

## Combine

| Sign | Meaning | Example |
|---|---|---|
| `&` | and | `today & p1` |
| <code>&#124;</code> | or | <code>today &#124; overdue</code> |
| `!` | not | `!@waiting` |
| `( )` | group | <code>(p1 &#124; p2) & 7 days</code> |
| `,` | several lists below each other | `overdue, today` |
| `*` | any text in a name | `@home*` |
| `\` | takes the next sign literally | `#Rock \& Roll` |

English and German words both work, whatever your language is: `überfällig`, `kein Datum`, `zugewiesen an: mich`.

## Examples

```text
(today | overdue) & #Work
```

What has to happen at work now.

```text
no date & !recurring & !subtask
```

What has not been planned yet.

```text
assigned to: others & overdue
```

Where somebody may need help.

```text
@errands & (no date | 3 days)
```

What you can do while you are out.
