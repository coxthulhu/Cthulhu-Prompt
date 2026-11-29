---
title: "Example: Investigate Category Persistence Bug"
category: "Bug Fixes"
---
There seems to be a bug when we have a category selected when the application closes. When we select a category in the sidebar tree either by navigating in the sidebar or by scrolling in the task collection screen, then close the application and reopen it, we're brought back to the top of the task collection screen. But if we do this with a task it correctly brings us back to the task. Why is this?
