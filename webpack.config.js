const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const CopyWebpackPlugin = require('copy-webpack-plugin');

/** @param {{ browser?: string }} env @param {{ mode?: string }} argv */
module.exports = (env = {}, argv = {}) => {
  const browser = env.browser || 'chrome';
  const isDev = argv.mode === 'development';
  const outDir = path.resolve(__dirname, `dist/${browser}`);

  return {
    mode: argv.mode || 'production',
    devtool: isDev ? 'inline-source-map' : 'source-map',
    entry: {
      background: path.resolve(__dirname, 'src/background/index.ts'),
      content: path.resolve(__dirname, 'src/content/index.ts'),
      popup: path.resolve(__dirname, 'src/popup/index.ts'),
    },
    output: {
      path: outDir,
      filename: '[name].js',
      clean: true,
    },
    resolve: {
      extensions: ['.ts', '.tsx', '.js'],
    },
    module: {
      rules: [
        {
          test: /\.tsx?$/,
          use: 'ts-loader',
          exclude: /node_modules/,
        },
      ],
    },
    plugins: [
      new HtmlWebpackPlugin({
        template: path.resolve(__dirname, 'src/popup/popup.html'),
        filename: 'popup.html',
        chunks: ['popup'],
      }),
      new CopyWebpackPlugin({
        patterns: [
          {
            from: path.resolve(__dirname, 'src/icons'),
            to: path.resolve(outDir, 'icons'),
            noErrorOnMissing: true,
          },
          {
            from: path.resolve(__dirname, 'src/_manifest/base.json'),
            to: path.resolve(outDir, 'manifest.json'),
            transform(content) {
              const base = JSON.parse(content.toString());
              // eslint-disable-next-line @typescript-eslint/no-var-requires
              const override = require(`./src/_manifest/${browser}.json`);
              return JSON.stringify({ ...base, ...override }, null, 2);
            },
          },
        ],
      }),
    ],
  };
};
