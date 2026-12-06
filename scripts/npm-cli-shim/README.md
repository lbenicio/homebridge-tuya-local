# npm CLI shim

`@semantic-release/npm` bundles the npm CLI as a dependency. This local package keeps its expected `npm` binary available while delegating commands to the npm executable provided by the Node.js environment. That avoids shipping npm's bundled dependency tree in this project's development lockfile.

The release workflow must install Node.js and npm before running semantic-release.
