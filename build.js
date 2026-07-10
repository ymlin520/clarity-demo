const fs = require('fs');
const path = require('path');

const dataPath = path.join(__dirname, 'data.json');
const templatePath = path.join(__dirname, 'template.html');
const outPath = path.join(__dirname, 'index.html');

const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const template = fs.readFileSync(templatePath, 'utf8');

const html = template
  .replace(/\{\{DASHBOARD_TITLE\}\}/g, data.dashboardTitle || '網站 UX 行為洞察儀表板')
  .replace('{{DATA_JSON}}', JSON.stringify(data))
  .replace('{{BUILD_TIME}}', new Date().toISOString());

fs.writeFileSync(outPath, html, 'utf8');
console.log('Built', outPath);
