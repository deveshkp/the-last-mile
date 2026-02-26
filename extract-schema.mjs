import fs from 'fs';

// Simple CSV parser
function parseCSV(content) {
  const lines = content.split('\n').filter(l => l.trim());
  if (lines.length === 0) return [];
  
  const headers = lines[0].replace(/^\ufeff/, '').split(',').map(h => h.trim());
  const records = [];
  
  for (let i = 1; i < lines.length; i++) {
    const values = lines[i].split(',').map(v => v.trim());
    const record = {};
    headers.forEach((h, idx) => {
      record[h] = values[idx] || '';
    });
    records.push(record);
  }
  
  return records;
}

const files = ['14th_Data.csv', '15th_Data.csv', '16th_Data.csv'];
const allData = [];

files.forEach(file => {
  try {
    const content = fs.readFileSync(file, 'utf-8');
    const records = parseCSV(content);
    allData.push(...records);
    console.error(`✓ Loaded ${file}: ${records.length} records`);
  } catch (e) {
    console.error(`✗ Error reading ${file}:`, e.message);
  }
});

// Analyze data types and ranges
const analysis = {};
if (allData.length > 0) {
  const headers = Object.keys(allData[0]);
  headers.forEach(h => {
    analysis[h] = { samples: [], types: new Set(), min: null, max: null, required: true, maxLength: 0 };
  });
  
  allData.forEach(row => {
    headers.forEach(h => {
      const val = row[h];
      if (!val || val.trim() === '') {
        analysis[h].required = false;
      } else {
        analysis[h].samples.push(val);
        analysis[h].maxLength = Math.max(analysis[h].maxLength, val.length);
        
        const numVal = parseFloat(val.replace(/[,;]/g, ''));
        if (!Number.isNaN(numVal)) {
          analysis[h].types.add('number');
          if (analysis[h].min === null || numVal < analysis[h].min) analysis[h].min = numVal;
          if (analysis[h].max === null || numVal > analysis[h].max) analysis[h].max = numVal;
        } else if (/^\d{1,2}\/\d{1,2}\/\d{4}/.test(val)) {
          analysis[h].types.add('date');
        } else {
          analysis[h].types.add('string');
        }
      }
    });
  });
}

// Generate YAML
let yaml = `contract:
  vendorId: V001
  vendorName: "Vendor Financial Services"
  version: 1
  effectiveDate: "${new Date().toISOString().split('T')[0]}"
  approvedBy: "SYSTEM"
  description: "Schema contract extracted from CSV files"

schema:
  fields:
`;

const typeMap = {
  'string': 'string',
  'number': 'decimal',
  'date': 'date'
};

Object.entries(analysis).forEach(([fieldName, info]) => {
  const types = Array.from(info.types);
  const primaryType = types.length > 0 ? types[0] : 'string';
  const mappedType = typeMap[primaryType] || 'string';
  
  let fieldYaml = `    - name: ${fieldName}
      type: ${mappedType}
      required: ${info.required}`;
  
  if (mappedType === 'string') {
    fieldYaml += `\n      maxLength: ${Math.min(info.maxLength + 10, 255)}`;
  } else if (mappedType === 'decimal') {
    fieldYaml += `\n      min: ${info.min}
      max: ${info.max}`;
  } else if (mappedType === 'date') {
    fieldYaml += `\n      format: "MM/DD/YYYY"`;
  }
  
  yaml += '\n' + fieldYaml;
});

yaml += `

qualityRules:
  - rule: NOT_NULL
    fields: [CUSIP, PORTFOLIO, INVNUM, MKT_VALUE, CUR_FACE, ORIG_FACE, PRICE]
    severity: HIGH

  - rule: TYPE_CHECK
    fields: [INVNUM, MKT_VALUE, CUR_FACE, ORIG_FACE, PRICE, WAL]
    severity: HIGH

  - rule: RANGE_CHECK
    fields: [PRICE, WAL, MKT_VALUE]
    severity: MEDIUM

  - rule: DAY_OVER_DAY
    fields: [MKT_VALUE, PRICE]
    thresholdPercent: 50
    severity: MEDIUM

  - rule: FORMAT_CHECK
    fields: [MATURITY]
    severity: MEDIUM

  - rule: DUPLICATE_CHECK
    fields: [CUSIP, PORTFOLIO, INVNUM]
    severity: HIGH

sanitization:
  stripBom: true
  stripSpecialChars: ["\\ufeff", ";", "#", "@", "$"]
  trimWhitespace: true
  normalizeCase: lowercase_headers

qualityThresholds:
  fileReject: 50
  fileWarning: 80
  recordAutoFix: 90
`;

fs.writeFileSync('schema-contract.yaml', yaml);
console.error('\n✓ Schema contract generated: schema-contract.yaml');
console.error(`\nAnalysis Summary:`);
console.error(`Total records analyzed: ${allData.length}`);
console.error(`Fields detected: ${Object.keys(analysis).length}`);
Object.entries(analysis).forEach(([field, info]) => {
  const types = Array.from(info.types).join('/');
  console.error(`  - ${field}: ${types} (required: ${info.required})`);
});
