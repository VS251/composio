---
'@composio/core': patch
---

Auto-uploaded local files now take their upload name's extension from the file name instead of the whole path. An extensionless file (`/home/me/proj/LICENSE`) or a dot in a directory name (`/home/me/my.project/Makefile`) no longer puts local directory names into the descriptor sent to the tool; such files fall back to the extension for their MIME type, as URL uploads already do.
