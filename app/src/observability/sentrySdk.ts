// The only Sentry calls the app makes. Importing this file lazily (instead of '@sentry/react' itself)
// lets the build tree-shake the rest of the SDK, such as Session Replay and the feedback widget.
export { init, captureException, addBreadcrumb } from '@sentry/react'
