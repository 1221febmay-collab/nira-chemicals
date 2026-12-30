const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");
const checks = [
  ["Nitrogen PSA", "RUNNABLE"],
  ["Ammonia", "PRESCRIBED"],
  ["Methanol", "EQUILIBRIUM LIMIT"],
  ["Micas", "TOPOLOGY ONLY"]
];
let fail = 0;
for (const [a, b] of checks) {
  if (html.includes(a) && html.includes(b)) {
    console.log("PASS", a, b);
  } else {
    console.log("FAIL", a, b);
    fail++;
  }
}
if (fail) { process.exit(1); }
console.log("ALL LABELS PRESENT");
