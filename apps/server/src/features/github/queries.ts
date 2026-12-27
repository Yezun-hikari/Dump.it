/** Every GraphQL document, so that they can be checked against the schema of GitHub. Fragments are not exported, they are no documents. */
const REACTIONS = 'reactionGroups { content viewerHasReacted reactors { totalCount } }';
const COMMENT = `fragment comment on IssueComment {
  id url author { login } body bodyHTML createdAt updatedAt lastEditedAt viewerDidAuthor viewerCanUpdate viewerCanDelete ${REACTIONS}
}`;
const COMMENTS = 'comments(last: 50, before: $cursor) { totalCount pageInfo { hasPreviousPage startCursor } nodes { ...comment } }';
const SUBJECT = `id number title url body bodyHTML createdAt updatedAt locked viewerCanReact author { login }
  labels(first: 100) { nodes { name color description } } assignees(first: 100) { nodes { login } } ${REACTIONS} ${COMMENTS}`;

/** Issues and pull requests have different types for `state`, hence the second name. */
export const DETAIL = `query ($owner: String!, $name: String!, $number: Int!, $cursor: String) {
  repository(owner: $owner, name: $name) {
    nameWithOwner isArchived viewerPermission
    issueOrPullRequest(number: $number) {
      __typename
      ... on Issue { ${SUBJECT} state stateReason viewerCanClose viewerCanReopen viewerCanLabel viewerCanAssign }
      ... on PullRequest { ${SUBJECT} prState: state isDraft }
    }
  }
}
${COMMENT}`;

export const OLDER_COMMENTS = `query ($owner: String!, $name: String!, $number: Int!, $cursor: String!) {
  repository(owner: $owner, name: $name) {
    issueOrPullRequest(number: $number) { ... on Issue { ${COMMENTS} } ... on PullRequest { ${COMMENTS} } }
  }
}
${COMMENT}`;

export const ISSUE = `query ($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    nameWithOwner
    issueOrPullRequest(number: $number) { __typename ... on Issue { id number title url closed } }
  }
}`;

export const ISSUE_STATES = 'query ($ids: [ID!]!) { nodes(ids: $ids) { ... on Issue { closed } } }';

export const REPOSITORY = `query ($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) { nameWithOwner isArchived hasIssuesEnabled viewerCanCreateIssues viewerPermission }
}`;

export const MENTIONABLE = `query ($owner: String!, $name: String!, $q: String) {
  repository(owner: $owner, name: $name) { users: mentionableUsers(first: 10, query: $q) { nodes { login name } } }
}`;
export const ASSIGNABLE = `query ($owner: String!, $name: String!, $q: String) {
  repository(owner: $owner, name: $name) { users: assignableUsers(first: 10, query: $q) { nodes { login name } } }
}`;

export const COMMENT_AUTHOR = 'query ($id: ID!) { node(id: $id) { __typename ... on IssueComment { viewerDidAuthor } } }';
export const ADD_COMMENT = `mutation ($id: ID!, $body: String!) {
  addComment(input: { subjectId: $id, body: $body }) { commentEdge { node { ...comment } } }
}
${COMMENT}`;
export const UPDATE_COMMENT = `mutation ($id: ID!, $body: String!) {
  updateIssueComment(input: { id: $id, body: $body }) { issueComment { ...comment } }
}
${COMMENT}`;
export const DELETE_COMMENT = 'mutation ($id: ID!) { deleteIssueComment(input: { id: $id }) { clientMutationId } }';

export const ADD_REACTION = `mutation ($id: ID!, $content: ReactionContent!) {
  change: addReaction(input: { subjectId: $id, content: $content }) { ${REACTIONS} }
}`;
export const REMOVE_REACTION = `mutation ($id: ID!, $content: ReactionContent!) {
  change: removeReaction(input: { subjectId: $id, content: $content }) { ${REACTIONS} }
}`;
