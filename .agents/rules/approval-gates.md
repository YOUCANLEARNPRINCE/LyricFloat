---
trigger: always_on
---

# Mandatory User Approval Gates

1. **No Unapproved GitHub Pushes:** Never run `git push` (branches or tags) or publish any GitHub Release without the user's explicit approval, AND always confirm first that automated tests pass and the user has verified the build/changes.
2. **No Unapproved Task Starts:** Never start any new task, feature, refactor, or Roadmap Part without first asking for the user's opinion, requirements, and explicit approval.
