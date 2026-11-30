'use strict';
const webpack = require('webpack');
const {browserConfig} = require('./browser-config.cjs');
const [root, entry, output] = process.argv.slice(2);

const config = {
  ...browserConfig(root), mode: 'production', target: 'web', context: root, entry,
  output: {filename: 'project.js', path: output, publicPath: '', globalObject: 'self'},
  plugins: [new webpack.optimize.LimitChunkCountPlugin({maxChunks: 1})],
  performance: {hints: false}
};
const compiler = webpack(config);
compiler.run((error, stats) => {
  if (error || stats.hasErrors()) {
    console.error(error ? error.message : stats.toString({all: false, errors: true, errorDetails: true}));
    process.exitCode = 1;
  } else {
    const files = new Set();
    const visit = modules => {
      for (const module of modules) {
        const file = module.resourceResolveData?.path || module.resource?.split('?')[0];
        if (file) files.add(file);
        if (module.modules) visit(module.modules);
      }
    };
    visit(stats.compilation.modules);
    const receipt = stats.toJson({all: false, assets: true, errors: true});
    console.log(JSON.stringify({...receipt, files: [...files].sort()}));
  }
  compiler.close(error => {if (error) {console.error(error.message); process.exitCode = 1;}});
});
