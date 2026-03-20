const axios = require('axios');

class BoardDataService {
    static async query(query, variables = {}) {
        const body = Object.keys(variables).length > 0
            ? { query, variables }
            : { query };
        const response = await axios.post('https://api.monday.com/v2', 
            body,
            {
                headers: {
                    'Authorization': process.env.MONDAY_API_TOKEN,
                    'Content-Type': 'application/json',
                    'API-Version': '2023-10'
                }
            }
        );
        if (response.data.errors) throw new Error(response.data.errors[0].message);
        return response.data.data;
    }

    static async getColumnMap(boardId, titles) {
        const response = await axios.post('https://api.monday.com/v2',
            { query: `query{boards(ids:${boardId}){columns{id title}}}` },
            { headers: { 'Authorization': process.env.MONDAY_API_TOKEN, 'API-Version': '2023-10' } }
        );
        const boardCols = response.data.data.boards[0].columns;
        const map = {};
        titles.forEach(t => {
            const found = boardCols.find(c => c.title.trim().toLowerCase() === t.trim().toLowerCase());
            if (found) map[found.id] = found.title;
        });
        return map;
    }

    static async getColumnMapById(boardId, titles) {
        const response = await axios.post('https://api.monday.com/v2',
            { query: `query{boards(ids:${boardId}){columns{id title}}}` },
            { headers: { 'Authorization': process.env.MONDAY_API_TOKEN, 'API-Version': '2023-10' } }
        );
        const boardCols = response.data.data.boards[0].columns;
        const map = {};
        titles.forEach(t => {
            const found = boardCols.find(c => c.title.trim().toLowerCase() === t.trim().toLowerCase());
            if (found) map[found.title] = found.id;
        });
        return map;
    }

    static async getMergedData(mainId, summaryId) {
    // Query main board with full fragments + linked item details for consignee
    const mainGql = `query($id:[ID!]){
        boards(ids:$id){
            id name
            items_page(limit:100){
                items{
                    id name
                    column_values{
                        id text type value
                        ...on MirrorValue{
                            display_value
                            mirrored_items{
                                mirrored_value{
                                    ...on TextValue{text}
                                    ...on NumbersValue{number text}
                                    ...on DateValue{date text}
                                    ...on StatusValue{label}
                                    ...on FormulaValue{display_value text}
                                    ...on MirrorValue{display_value}
                                }
                            }
                        }
                        ...on FormulaValue{display_value text}
                        ...on BoardRelationValue{
                            display_value
                            linked_items {
                                id
                                column_values {
                                    id text type
                                    ...on MirrorValue{display_value}
                                    ...on FormulaValue{display_value text}
                                }
                            }
                        }
                    }
                }
            }
        }
    }`;
    const mainData = await this.query(mainGql, { id: [mainId] });
    const main = mainData.boards[0];

    // Query summary board — fetch address and GST columns for consignee lookup
    const summaryGql = `query($id:[ID!]){
        boards(ids:$id){
            id
            items_page(limit:100){
                items{
                    id
                    column_values{
                        id text type
                        ...on FormulaValue{display_value text}
                        ...on MirrorValue{display_value}
                        ...on TextValue{text}
                    }
                }
            }
        }
    }`;
    const summaryData = await this.query(summaryGql, { id: [summaryId] });
    const summaryBoard = summaryData.boards[0];

    // Get column ID map for the summary board
    const scColRes = await axios.post('https://api.monday.com/v2',
        { query: `query{boards(ids:${summaryId}){columns{id title}}}` },
        { headers: { 'Authorization': process.env.MONDAY_API_TOKEN, 'API-Version': '2023-10' } }
    );
    const scCols = scColRes.data.data.boards[0].columns;
    const scIdByTitle = {};
    scCols.forEach(c => { scIdByTitle[c.title.toLowerCase()] = c.id; });

    const summaryLookup = {};
    if (summaryBoard) {
        summaryBoard.items_page.items.forEach(item => {
            const getScVal = (title) => {
                const id = scIdByTitle[title.toLowerCase()];
                if (!id) return '';
                const cv = item.column_values.find(c => c.id === id);
                return cv ? (cv.display_value || cv.text || '') : '';
            };
            summaryLookup[item.id] = {
                summary:         getScVal('Summary') || '-',
                buyerAddress:    getScVal('Buyer Office Address') || getScVal('Buyer Mill/Factory/Delivery Address') || '',
                buyerGST:        getScVal('Buyer CGST') || '',
                supplierAddress: getScVal('Supplier Office Address') || getScVal('Supplier Mill/Factory/Delivery Address') || '',
                supplierGST:     getScVal('Supplier CGST') || '',
            };
        });
    }
    return { main, summaryLookup };
}

    // Returns { itemId: { buyerAssetId, supplierAssetId } }
    static async getFileAssets(boardId, buyerColId, supplierColId) {
        if (!buyerColId && !supplierColId) return {};
        const colIds = [buyerColId, supplierColId].filter(Boolean);
        const gql = `query($ids:[ID!]){
            boards(ids:$ids){
                items_page(limit:100){
                    items{
                        id
                        column_values(ids:${JSON.stringify(colIds)}){
                            id
                            ...on FileValue {
                                files {
                                    ...on FileAssetValue { asset_id }
                                }
                            }
                        }
                    }
                }
            }
        }`;
        const data = await this.query(gql, { ids: [parseInt(boardId)] });
        const result = {};
        data.boards[0].items_page.items.forEach(item => {
            const buyerCol    = item.column_values.find(cv => cv.id === buyerColId);
            const supplierCol = item.column_values.find(cv => cv.id === supplierColId);
            result[item.id] = {
                buyerAssetId:    buyerCol?.files?.[0]?.asset_id    || null,
                supplierAssetId: supplierCol?.files?.[0]?.asset_id || null,
            };
        });
        return result;
    }

    static async getFreightAssets(boardId, freightColId) {
        if (!freightColId) return {};
        const gql = `query($ids:[ID!]){
            boards(ids:$ids){
                items_page(limit:100){
                    items{
                        id
                        column_values(ids:${JSON.stringify([freightColId])}){
                            id
                            ...on FileValue {
                                files {
                                    ...on FileAssetValue { asset_id }
                                }
                            }
                        }
                    }
                }
            }
        }`;
        const data = await this.query(gql, { ids: [parseInt(boardId)] });
        const result = {};
        data.boards[0].items_page.items.forEach(item => {
            const col = item.column_values.find(cv => cv.id === freightColId);
            result[item.id] = {
                freightAssetId: col?.files?.[0]?.asset_id || null,
            };
        });
        return result;
    }

static formatItems(items, summaryLookup, columnMap) {
    const allowedIds = Object.keys(columnMap);

    return items.map(item => {
        const values = {};
        let foundSummary = '-';

        item.column_values.forEach(cv => {
            if (allowedIds.includes(cv.id)) {
                let val = '';

                if (cv.type === 'mirror' || cv.type === 'formula' || cv.type === 'board_relation') {
                    // display_value is the reliable field for these types
                    val = (cv.display_value && cv.display_value !== 'null') ? cv.display_value : '';
                } else {
                    // text works for: numbers, date, text, status, auto_number, long_text
                    val = cv.text || '';
                }

                values[cv.id] = val;
            }

            // Extract consignee address/GST from board_relation linked items
            if (cv.type === 'board_relation' && cv.linked_items && cv.linked_items.length > 0) {
                const linkedItem = cv.linked_items[0];
                const linkedVals = linkedItem.column_values || [];
                // Get all non-empty text values from the linked item
                const texts = linkedVals
                    .map(lv => lv.display_value || lv.text || '')
                    .filter(v => v && v !== 'null' && v.trim() !== '');
                // Heuristic: GST numbers match pattern like 33XXXXX or similar (15 chars alphanumeric)
                const gst  = texts.find(v => /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[0-9A-Z]{3}$/.test(v.trim())) || '';
                const addr = texts.find(v => v !== gst && v.length > 5 && v !== cv.display_value) || '';
                if (addr) values['_consigneeAddress'] = addr;
                if (gst)  values['_consigneeGST']     = gst;
            }

            // Summary handshake
            if (cv.linked_items && cv.linked_items.length > 0) {
                const linkedId = cv.linked_items[0].id;
                if (summaryLookup[linkedId]) {
                    const sc = summaryLookup[linkedId];
                    foundSummary = sc.summary || '-';
                    if (!values['_consigneeAddress']) values['_consigneeAddress'] = sc.buyerAddress || '';
                    if (!values['_consigneeGST'])     values['_consigneeGST']     = sc.buyerGST || '';
                }
            }
        });

        values['summary_field'] = foundSummary;
        return { id: item.id, name: item.name, values };
    });
}
}

module.exports = BoardDataService;