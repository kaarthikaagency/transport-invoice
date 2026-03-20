require('dotenv').config();
const express  = require('express');
const cors     = require('cors');
const path     = require('path');
const multer   = require('multer');
const axios    = require('axios');
const FormData = require('form-data');
const apiRoutes = require('../routes/api');

const app    = express();
const upload = multer();

// ─── In-memory PDF preview store (auto-expires after 5 mins) ─────────────────
const previewStore = new Map();
function storePreview(buffer) {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2);
    previewStore.set(id, { buffer, expires: Date.now() + 5 * 60 * 1000 });
    // Cleanup expired previews
    for (const [k, v] of previewStore) {
        if (v.expires < Date.now()) previewStore.delete(k);
    }
    return id;
}

app.use(cors());
app.use(express.json());

// ─── PDF Preview: upload to memory, serve as https URL ──────────────────────
app.post('/api/preview-pdf', upload.single('file'), (req, res) => {
    try {
        if (!req.file) throw new Error('No file received');
        const id = storePreview(req.file.buffer);
        res.json({ success: true, previewId: id });
    } catch(e) {
        res.status(500).json({ success: false, error: e.message });
    }
});

app.get('/preview/:id', (req, res) => {
    const entry = previewStore.get(req.params.id);
    if (!entry || entry.expires < Date.now()) {
        return res.status(404).send('Preview expired or not found');
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline');
    res.send(entry.buffer);
});

// ─── CSP headers for Monday hosted environment ────────────────────────────────
app.use((req, res, next) => {
    res.setHeader('Content-Security-Policy',
        "default-src 'self'; " +
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdnjs.cloudflare.com https://cdn.monday.com; " +
        "style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data: blob: https:; " +
        "font-src 'self' data: https:; " +
        "connect-src 'self' https://api.monday.com https://cdn.monday.com blob: https://*.monday.app; " +
        "frame-src 'self'; " +
        "worker-src 'self' blob: data:;"
    );
    next();
});

// API routes — must be before static so /api/* isn't intercepted
app.use('/api', apiRoutes);

// ── DEBUG: dump raw with mirror values ───────────────────────────────────────
app.get('/raw', async (req, res) => {
    try {
        const boardId = process.env.MAIN_BOARD_ID;
        const response = await axios.post('https://api.monday.com/v2',
            { query: `query{boards(ids:${boardId}){items_page(limit:1){items{id name column_values{id type text value ... on MirrorValue{display_value mirrored_items{mirrored_value{...on TextValue{text}...on NumbersValue{number text}...on DateValue{date text}...on StatusValue{label}...on FormulaValue{display_value text}...on MirrorValue{display_value}}}} ... on BoardRelationValue{display_value linked_items{id name}}... on FormulaValue{display_value text}}}}}}`},
            { headers: { 'Authorization': process.env.MONDAY_API_TOKEN, 'API-Version': '2023-10', 'Content-Type': 'application/json' } }
        );
        res.json(response.data);
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/columns', async (req, res) => {
    try {
        const boardId = process.env.MAIN_BOARD_ID;
        const response = await axios.post('https://api.monday.com/v2',
            { query: `query{boards(ids:${boardId}){columns{id title type}}}` },
            { headers: { 'Authorization': process.env.MONDAY_API_TOKEN, 'API-Version': '2023-10' } }
        );
        res.json(response.data.data.boards[0].columns);
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/compare', async (req, res) => {
    try {
        const boardId = process.env.MAIN_BOARD_ID;
        const response = await axios.post('https://api.monday.com/v2',
            { query: `query{boards(ids:${boardId}){columns{id title type}}}` },
            { headers: { 'Authorization': process.env.MONDAY_API_TOKEN, 'API-Version': '2023-10', 'Content-Type': 'application/json' } }
        );
        const boardCols = response.data.data.boards[0].columns;
        const TITLES = [
            'Business Units', 'Account Details', 'Address', 'Phone 1',
            'KT INV. NO.', 'Date', 'From', 'To',
            'Counts', 'No. Of Bags', 'Bag Weight', 'Total Weight',
            'Mill Bill No.', 'Delivered To', 'Lr. No./Date', 'Type',
            'Rate', 'Total Amount', 'Remarks', 'Sales Confirmation',
            'Driver Contact Phone', 'Transporter Name', 'Vehicle Number'
        ];
        const matched = [], unmatched = [];
        TITLES.forEach(t => {
            const found = boardCols.find(c => c.title.trim().toLowerCase() === t.trim().toLowerCase());
            if (found) matched.push({ title: t, id: found.id, type: found.type });
            else unmatched.push({ wanted: t, boardHas: boardCols.map(c => `"${c.title}"`).join(', ') });
        });
        res.json({ matched: matched.length, unmatched: unmatched.length, unmatchedList: unmatched.map(u => u.wanted) });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.use(express.static(path.join(__dirname, '..')));

// ─── Upload PDF to Monday.com file column ─────────────────────────────────────
app.post('/api/upload-pdf', upload.single('file'), async (req, res) => {
    try {
        const { itemId, type, columnId } = req.body;

        console.log('Upload request received:', { itemId, type, columnId, hasFile: !!req.file });

        if (!itemId)   throw new Error('itemId is required');
        if (!columnId) throw new Error(`columnId is missing — check that "Buyer Document" / "Supplier Document" column titles match exactly on your Monday board`);
        if (!req.file) throw new Error('No file received');

        const label    = type === 'supplier' ? 'Supplier' : 'Buyer';
        const filename = `${label}-Confirmation-${itemId}-${Date.now()}.pdf`;

        const query = `mutation add_file($file: File!) {
            add_file_to_column(item_id: ${itemId}, column_id: "${columnId}", file: $file) {
                id
            }
        }`;

        const form = new FormData();
        form.append('query',     query);
        form.append('variables', JSON.stringify({ file: null }));
        form.append('map',       JSON.stringify({ '0': ['variables.file'] }));
        form.append('0', req.file.buffer, {
            filename,
            contentType: 'application/pdf',
            knownLength: req.file.buffer.length
        });

        console.log('Uploading to Monday — itemId:', itemId, '| columnId:', columnId, '| file:', filename);

        const response = await axios.post('https://api.monday.com/v2/file', form, {
            headers: {
                ...form.getHeaders(),
                'Authorization': process.env.MONDAY_API_TOKEN,
                'API-Version':   '2023-10'
            }
        });

        console.log('Monday API response:', JSON.stringify(response.data, null, 2));

        if (response.data.errors) {
            throw new Error(response.data.errors[0].message);
        }

        console.log(`✅ ${label} PDF uploaded for item ${itemId}`);
        res.json({ success: true, type, data: response.data });
    } catch (err) {
        console.error('Upload error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── Clear a file column on Monday.com ───────────────────────────────────────
app.post('/api/delete-file', async (req, res) => {
    try {
        const { itemId, columnId } = req.body;
        const boardId = req.body.boardId || process.env.MAIN_BOARD_ID;
        if (!itemId || !columnId || !boardId) throw new Error('itemId, columnId and boardId are required');

        const query = `mutation($boardId: ID!, $itemId: ID!, $columnId: String!, $value: JSON!) {
            change_column_value(board_id: $boardId, item_id: $itemId, column_id: $columnId, value: $value) { id }
        }`;

        const response = await axios.post('https://api.monday.com/v2',
            { query, variables: { boardId: String(boardId), itemId: String(itemId), columnId: String(columnId), value: JSON.stringify({ clear_all: true }) } },
            { headers: {
                'Content-Type': 'application/json',
                'Authorization': process.env.MONDAY_API_TOKEN,
                'API-Version':   '2023-10'
            }}
        );
        if (response.data.errors) throw new Error(response.data.errors[0].message);
        console.log('Cleared file column ' + columnId + ' for item ' + itemId);
        res.json({ success: true });
    } catch (err) {
        console.error('Clear file error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Serve view-data.html for all routes Monday might load it from
app.get('/view-data', (req, res) =>
    res.sendFile(path.join(__dirname, '../view-data.html'))
);
app.get('/', (req, res) =>
    res.sendFile(path.join(__dirname, '../view-data.html'))
);
app.get('/src', (req, res) =>
    res.sendFile(path.join(__dirname, '../view-data.html'))
);

// const PORT = process.env.PORT || 3000;
const PORT = 3000;
app.listen(PORT, () => console.log(`Server running: http://localhost:${PORT}/view-data`));
