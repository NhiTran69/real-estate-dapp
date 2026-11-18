/* eslint-disable no-undef */
// Thiết lập chung cho React test (CRA tự load file này).
const { TextEncoder, TextDecoder } = require("util");

if (typeof global.TextEncoder === "undefined") {
  global.TextEncoder = TextEncoder;
}
if (typeof global.TextDecoder === "undefined") {
  global.TextDecoder = TextDecoder;
}

global.IS_REACT_ACT_ENVIRONMENT = true;
