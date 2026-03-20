const https = require('https');
const fs    = require('fs');
const path  = require('path');

const LIBS = [
    {
        url: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
        tag: '<script src="/libs/jspdf.umd.min.js"></script>'
    },
    {
        url: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.25/jspdf.plugin.autotable.min.js',
        tag: '<script src="/libs/jspdf.plugin.autotable.min.js"></script>'
    }
];

function fetch(url) {
    return new Promise((resolve, reject) => {
        https.get(url, res => {
            if (res.statusCode === 301 || res.statusCode === 302) {
                return fetch(res.headers.location).then(resolve).catch(reject);
            }
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => resolve(data));
        }).on('error', reject);
    });
}

(async () => {
    const htmlPath = path.join(__dirname, 'view-data.html');
    let html = fs.readFileSync(htmlPath, 'utf8');

    // Remove any stale SDK references
    html = html.replace(/<script src="[^"]*monday-sdk[^"]*"><\/script>\n?/g, '');
    html = html.replace(/<script src="[^"]*cdn\.monday\.com[^"]*"><\/script>\n?/g, '');
    console.log('Cleaned any SDK references');

    for (const lib of LIBS) {
        if (html.includes(lib.tag)) {
            console.log('Downloading:', lib.url);
            const content = await fetch(lib.url);
            console.log('  size:', content.length, 'bytes');
            html = html.replace(lib.tag, `<script>${content}</script>`);
            console.log('  Inlined!');
        } else {
            console.log('Already inlined or tag not found:', lib.tag);
        }
    }

    fs.writeFileSync(htmlPath, html);

    const final = fs.readFileSync(htmlPath, 'utf8');
    console.log('\n--- Verification ---');
    console.log('monday-sdk present:', final.includes('monday-sdk') ? 'YES (BAD)' : 'NO (good)');
    console.log('/libs/ tags present:', final.includes('src="/libs/') ? 'YES (BAD)' : 'NO (good)');
    console.log('jsPDF inlined:', final.includes('jsPDF') ? 'YES (good)' : 'NO (BAD)');
    console.log('\nDone! Now run: mapps code:push');
})();