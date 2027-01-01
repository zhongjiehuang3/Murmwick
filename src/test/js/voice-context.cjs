// Some audio tests execute an isolated section of advanced.js. Load the
// actual shared role predicate and OpenAI regression fixture alongside it.
const vm = require('node:vm');
const app = require('node:fs').readFileSync(__dirname + '/../../main/webapp/app.js', 'utf8');
const catalog = require('../resources/catalog.json');
const liveVoiceModel =
  vm.runInNewContext('(' + app.match(/function liveVoiceModel[^]*?\n}/)[0] + ')', {catalog});
module.exports = values => vm.createContext({liveVoiceModel, ...values});
