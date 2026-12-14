import type { NextConfig } from 'next';

const config: NextConfig = {
  // Native image code (sharp) and the HTML reader load straight from node_modules on the server.
  serverExternalPackages: ['sharp', 'cheerio'],
  // Your exports are read when the app runs; never list them as part of the build.
  outputFileTracingExcludes: { '*': ['./data/**'] },
  // Do not write AGENTS.md notes into the project.
  agentRules: false,
  // The Next.js dev button sits bottom-left, right on top of the app dock.
  devIndicators: false,
  experimental: { agentUpgrade: false },
};

export default config;
