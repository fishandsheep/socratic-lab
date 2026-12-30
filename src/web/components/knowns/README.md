# Knowns UI in Socratic Lab

The MIT license in this directory covers the adapted sources from the [Knowns UI registry](https://knowns-ui.com/components). The free registry endpoint is `https://ui.knowns.dev/r/<name>.json`.

The modules in `ui/` use local relative imports. They come from button, spinner, input, kbd, textarea, toggle-group, tabs, sheet, menu, popover, tooltip, message-actions, code-block, motion, knowns-core, knowns-field and knowns-floating. The global stylesheet maps their Tailwind tokens to the app's theme. Keep the Chinese labels, clipboard error handling, optional feedback controls, and code rendering slots when updating upstream sources.

ChatComposer and Sidebar use the relevant layout, input, and motion pieces with the lab's own session state, voice input, and provider controls. Dialog wraps the native modal lifecycle. ApprovalCard adapts the Approval Prompt layout to the actual option IDs supplied by each provider.
