const express = require('express');
const router  = express.Router();
const Service = require('../services/board-data-service');

const TITLES = [
    'Business Units', 'Account Details', 'Address', 'Phone 1',
    'KT INV. NO.', 'Date', 'From', 'To',
    'Counts', 'No. Of Bags', 'Bag Weight', 'Total Weight',
    'Mill Bill No.', 'Delivered To', 'Lr. No./Date', 'Type',
    'Rate', 'Total Amount', 'Remarks', 'Sales Confirmation',
    'Driver Contact Phone', 'Transporter Name', 'Vehicle Number'
];

router.post('/view-sales-confirmation', async (req, res) => {
    try {
        // Accept boardId from request body OR fall back to .env
        const boardId        = req.body.boardId || process.env.MAIN_BOARD_ID;
        const SUMMARY_BOARD_ID = process.env.SUMMARY_BOARD_ID;

        if (!boardId)          throw new Error('Board ID is required (pass in request or set MAIN_BOARD_ID in .env)');
        if (!SUMMARY_BOARD_ID) throw new Error('SUMMARY_BOARD_ID is not defined in .env');

        // columnMap     -> { col_id: "Title" }   used to render the HTML table
        // columnMapById -> { "Title": "col_id" }  used by browser to look up values by name
        const columnMap     = await Service.getColumnMap(boardId, TITLES);
        const columnMapById = await Service.getColumnMapById(boardId, TITLES);

        // Guaranteed fallback — merge known column IDs so dynamic matching failures don't break the app
        const knownColumns = {
            'Business Units':       'board_relation_mm15kvx0',
            'Account Details':      'lookup_mm15w5x3',
            'Address':              'lookup_mm15mkfw',
            'Phone 1':              'lookup_mm157b6a',
            'KT INV. NO.':          'autonumber_mm15v2e5',
            'Date':                 'date4',
            'From':                 'lookup_mm15ykt3',
            'To':                   'lookup_mm15m6df',
            'Counts':               'lookup_mm159mv8',
            'No. Of Bags':          'lookup_mm15c24v',
            'Bag Weight':           'numeric_mm15kmcq',
            'Total Weight':         'formula_mm15vqm',
            'Mill Bill No.':        'numeric_mm15ehw6',
            'Delivered To':         'text_mm151new',
            'Lr. No./Date':         'date_mm15bzhg',
            'Type':                 'status',
            'Rate':                 'numeric_mm15dr4k',
            'Total Amount':         'formula_mm15rjfh',
            'Remarks':              'long_text_mm15hf',
            'Sales Confirmation':   'board_relation_mm1ffvaq',
            'Driver Contact Phone': 'lookup_mm1frkmx',
            'Transporter Name':     'lookup_mm1ffs36',
            'Vehicle Number':       'lookup_mm1fmdw3'
        };
        // Merge: dynamic result takes priority, fallback fills missing ones
        Object.keys(knownColumns).forEach(title => {
            if (!columnMapById[title]) columnMapById[title] = knownColumns[title];
            if (!columnMap[knownColumns[title]]) columnMap[knownColumns[title]] = title;
        });

        if (req.body.debug) {
            return res.json({ debug: true, columnMapById, columnMapByIdCount: Object.keys(columnMapById).length, boardId, TITLES });
        }

        // Look up Freight Invoice file column
        const fileColMap      = await Service.getColumnMapById(boardId, ['Document']);
        const freightColumnId = fileColMap['Document'] || null;

        const { main, summaryLookup } = await Service.getMergedData(boardId, SUMMARY_BOARD_ID);
        const items = Service.formatItems(main.items_page.items, summaryLookup, columnMap);

        // Fetch freight file assets
        let freightAssets = {};
        if (freightColumnId) {
            try { freightAssets = await Service.getFreightAssets(boardId, freightColumnId); } catch(e) {}
        }

        items.forEach(item => {
            const asset = freightAssets[item.id] || {};
            item.freightAssetId = asset.freightAssetId || null;
            item.hasFreightDoc  = !!asset.freightAssetId;
        });

        columnMap['summary_field'] = 'Summary';

        res.json({
            success: true,
            boardId,
            boardName: main.name,
            columnMap,
            columnMapById,
            freightColumnId,
            items
        });
    } catch (err) {
        console.error('Route Error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

module.exports = router;