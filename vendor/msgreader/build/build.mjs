import { build } from 'esbuild';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
await build({
  entryPoints: ['entry.js'], bundle: true, format: 'esm', platform: 'browser', minify: true, target: 'es2020',
  outfile: '../msg.mjs', legalComments: 'eof',
  alias: { stream: require.resolve('stream-browserify'), events: require.resolve('events/'), string_decoder: require.resolve('string_decoder/'), util: require.resolve('util/'), buffer: require.resolve('buffer/') },
  inject: ['shims.js'], define: { global: 'globalThis' },
  banner: { js: '/* Outlook .msg parser bundle: @kenjiuno/msgreader 1.29.0 (Apache-2.0), @kenjiuno/decompressrtf 0.1.4 (MIT), rtf-stream-parser 4.0.0 (MIT), buffer/stream-browserify/events/string_decoder/util/process (MIT). Built with esbuild, see vendor/msgreader/build */' },
});
