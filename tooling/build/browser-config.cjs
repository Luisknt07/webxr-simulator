'use strict';
const path = require('node:path');
const TerserPlugin = require('terser-webpack-plugin');

function browserConfig(root) {
  return {
    devtool: false,
    module: {rules: [
      {test: /[\\/]three[\\/]build[\\/]three(?:\.module)?\.js$/, use: path.join(root, 'tooling/build/loaders/three-r112-instancing.js')},
      // Several industrial factories use lazy CommonJS calls to break import
      // cycles inside older ES modules. Keep those calls inside the bundle.
      {test: /\.js$/, include: path.join(root, 'modules/logistica-industrial'), type: 'javascript/auto'},
      {test: /\.m?js$/, resolve: {fullySpecified: false}}
    ]},
    resolve: {extensions: ['.mjs', '.js', '.json'], alias: {'three$': path.join(root, 'node_modules/three/build/three.module.js')}},
    optimization: {
      splitChunks: false, runtimeChunk: false,
      minimizer: [new TerserPlugin({
        parallel: 2, extractComments: false,
        terserOptions: {format: {comments: /@license|@preserve|^!/i}}
      })]
    }
  };
}

module.exports = {browserConfig};
