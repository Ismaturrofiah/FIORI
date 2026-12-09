sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/ui/core/Fragment",
    "sap/m/MessageToast",
    "sap/m/GenericTile",
    "sap/m/SearchField",
    "sap/m/Select",
    "sap/m/Button",
    "sap/ui/export/Spreadsheet",
    "sap/ui/export/library",
    "prpayment/projectprpayment/model/formatter",
    "prpayment/projectprpayment/model/StandardPRNavigation"
], function (
    Controller,
    JSONModel,
    Fragment,
    MessageToast,
    GenericTile,
    SearchField,
    Select,
    Button,
    Spreadsheet,
    exportLibrary,
    formatter,
    StandardPRNavigation
) {
    "use strict";

    const EdmType = exportLibrary.EdmType;

    return Controller.extend("prpayment.projectprpayment.controller.View1", {
        formatter: formatter,

        onInit: function () {
            this._pViewSettingsDialog = null;
            this._pPODialog = null;
            this._pGRDialog = null;
            this._pIRDialog = null;
            this._allRecords = [];
            this._filteredRecords = [];
            this._currentYear = new Date().getFullYear();

            const oViewModel = new JSONModel({
                searchQuery: "",
                selectedYear: "CURRENT", // Default: Current Year
                currentYear: this._currentYear,
                currentYearLabel: `Tahun Berjalan (${this._currentYear})`,
                prDateFrom: null,
                prDateTo: null,
                selectedPlant: "",
                selectedPurchasingGroup: "",
                selectedMaterial: "",
                selectedStatus: "",
                selectedCurrency: "",
                selectedAging: "",
                agingChartSummary: "Klik batang grafik untuk memfilter tabel",
                agingActiveLabel: "",
                agingChart: {
                    maxTick: 4,
                    midTick: 2,
                    bar0to7: { count: 0, height: "0px" },
                    bar8to14: { count: 0, height: "0px" },
                    bar15to30: { count: 0, height: "0px" },
                    barGt30: { count: 0, height: "0px" }
                },
                processChart: {
                    totalPR: 0,
                    svgHtml: "",
                    items: []
                },
                selectedHighlight: "ALL", // ALL | PR_OPEN | PO_OPEN (KPI tile filter)
                pageSize: "50", // Default: 50 items per screen
                currentPage: 1,
                totalPages: 1,
                pageStart: 0,
                pageEnd: 0,
                totalCount: 0,
                hasPrev: false,
                hasNext: false,
                pageButtons: [],
                // Highlight Summary Counters
                kpiTotal: 0,
                kpiPROpen: 0,
                kpiPOOpen: 0,
                kpiGRPending: 0,
                kpiInvoicePending: 0,
                highlightTotalPR: 0,
                highlightPeriodLabel: `Tahun Berjalan (${this._currentYear})`,
                hasActiveFilter: true,
                activeFilterText: `Tahun Transaksi: ${this._currentYear} (Tahun Berjalan)`,
                // Dynamic Dropdown Lists
                yearList: [
                    { key: "CURRENT", text: `Tahun Berjalan (${this._currentYear})` },
                    { key: "ALL", text: "Semua Tahun" }
                ],
                plantList: [{ key: "", text: "Semua Plant" }],
                purchasingGroupList: [{ key: "", text: "Semua Purchasing Group" }],
                statusList: [{ key: "", text: "Semua Payment Status" }],
                currencyList: [{ key: "", text: "Semua Mata Uang" }]
            });

            this.getView().setModel(oViewModel, "viewModel");

            // Model dedicated to holding current paginated items
            const oTableModel = new JSONModel({
                displayedItems: []
            });
            this.getView().setModel(oTableModel, "tableModel");

            // Attach click & keyboard delegates to the 4 PR to GR Aging bar columns
            this._attachAgingBarHandlers();

            // Load data from OData model once initialized
            this._loadDataFromOData();
        },

        _attachAgingBarHandlers: function () {
            ["agingBar0_7", "agingBar8_14", "agingBar15_30", "agingBarGt30"].forEach((sId) => {
                const oCol = this.byId(sId);
                if (oCol) {
                    oCol.addEventDelegate({
                        onAfterRendering: () => {
                            const oDom = oCol.getDomRef();
                            if (oDom) {
                                oDom.setAttribute("role", "button");
                                oDom.setAttribute("tabindex", "0");
                            }
                        },
                        onclick: () => {
                            this.onAgingBarPress(oCol);
                        },
                        onkeydown: (oKeyEvt) => {
                            if (oKeyEvt.key === "Enter" || oKeyEvt.key === " ") {
                                oKeyEvt.preventDefault();
                                this.onAgingBarPress(oCol);
                            }
                        }
                    });
                }
            });
        },

        _getViewModel: function () {
            return this.getView().getModel("viewModel");
        },

        /**
         * Reads all data from the CDS OData Service
         */
        _loadDataFromOData: function () {
            const oOwner = this.getOwnerComponent();
            const oModel = (oOwner && oOwner.getModel()) || this.getView().getModel();
            if (!oModel) {
                return;
            }

            const fnRead = () => {
                oModel.read("/Z_PRtoPayment", {
                    success: (oData) => {
                        const aRaw = (oData && oData.results) || [];
                        this._allRecords = aRaw.map((item) => this._normalizeRecord(item));
                        if (oOwner) {
                            oOwner.setModel(new JSONModel(this._allRecords), "allPRRecords");
                        }
                        this._populateFilterDropdowns();
                        this._applyFiltersAndPagination();
                    },
                    error: () => {
                        MessageToast.show("Gagal memuat data dari CDS OData Service.");
                    }
                });
            };

            oModel.metadataLoaded().then(fnRead).catch(fnRead);
        },

        /**
         * Normalizes CDS record fields (e.g. PaymentStatus casing/alias variants)
         */
        _normalizeRecord: function (item) {
            if (!item || typeof item !== "object") {
                return item;
            }
            let rawStatus = item.PaymentStatus;
            if (rawStatus === undefined || rawStatus === null || String(rawStatus).trim() === "") {
                rawStatus = item.payment_status ?? item.paymentStatus ?? item.PAYMENT_STATUS;
                if (rawStatus === undefined || rawStatus === null) {
                    const sKey = Object.keys(item).find((k) => k.replace(/_/g, "").toLowerCase() === "paymentstatus");
                    rawStatus = sKey ? item[sKey] : "";
                }
            }
            return Object.assign({}, item, {
                PaymentStatus: rawStatus !== undefined && rawStatus !== null ? String(rawStatus).trim() : ""
            });
        },

        /**
         * Extracts Date object from Date or OData date string
         * @param {Date|string|null} [dateVal] date value
         * @returns {Date|null} parsed date
         */
        _getRecordDate: function (dateVal) {
            if (!dateVal) {
                return null;
            }
            if (dateVal instanceof Date) {
                return dateVal;
            }
            if (typeof dateVal === "string") {
                if (dateVal.includes("/Date(")) {
                    const ts = parseInt(dateVal.replace(/\/Date\((\d+)\)\//, "$1"), 10);
                    if (!isNaN(ts)) {
                        return new Date(ts);
                    }
                }
                const parsed = new Date(dateVal);
                if (!isNaN(parsed.getTime())) {
                    return parsed;
                }
            }
            return null;
        },

        /**
         * Extracts year number from Date or OData date string
         * @param {Date|string|null} [dateVal] date value
         * @returns {number|null} year
         */
        _getRecordYear: function (dateVal) {
            const d = this._getRecordDate(dateVal);
            return d ? d.getFullYear() : null;
        },

        /**
         * Populates dynamic filter dropdown lists from the current dataset:
         * - Transaction Year from PR Date
         * - Plant list from table
         * - Purchasing Group list from table
         * - Overall Status list from table
         * - Currency list from table
         */
        _populateFilterDropdowns: function () {
            const oViewModel = this._getViewModel();
            if (!oViewModel) {
                return;
            }

            const yearSet = new Set();
            const plantSet = new Set();
            const pGroupSet = new Set();
            const statusSet = new Set();
            const currencySet = new Set();

            this._allRecords.forEach((item) => {
                const nYear = this._getRecordYear(item.PurchaseReqnCreationDate);
                if (nYear) {
                    yearSet.add(nYear);
                }
                if (item.Plant) {
                    plantSet.add(String(item.Plant).trim());
                }
                if (item.PurchasingGroup) {
                    pGroupSet.add(String(item.PurchasingGroup).trim());
                }
                if (item.PaymentStatus) {
                    statusSet.add(String(item.PaymentStatus).trim());
                }
                if (item.PurReqnItemCurrency) {
                    currencySet.add(String(item.PurReqnItemCurrency).trim());
                }
                if (item.DocumentCurrency) {
                    currencySet.add(String(item.DocumentCurrency).trim());
                }
                if (item.Currency) {
                    currencySet.add(String(item.Currency).trim());
                }
            });

            const toKeyText = (v) => ({ key: String(v), text: String(v) });

            oViewModel.setProperty("/yearList", [
                { key: "CURRENT", text: `Tahun Berjalan (${this._currentYear})` },
                { key: "ALL", text: "Semua Tahun" }
            ].concat(Array.from(yearSet).sort((a, b) => b - a).map(toKeyText)));

            oViewModel.setProperty("/plantList", [{ key: "", text: "Semua Plant" }]
                .concat(Array.from(plantSet).sort().map(toKeyText)));

            oViewModel.setProperty("/purchasingGroupList", [{ key: "", text: "Semua Purchasing Group" }]
                .concat(Array.from(pGroupSet).sort().map(toKeyText)));

            oViewModel.setProperty("/statusList", [{ key: "", text: "Semua Payment Status" }]
                .concat(Array.from(statusSet).sort().map(toKeyText)));

            oViewModel.setProperty("/currencyList", [{ key: "", text: "Semua Mata Uang" }]
                .concat(Array.from(currencySet).sort().map(toKeyText)));
        },

        /**
         * Filter matcher: Year filter
         */
        _matchesYear: function (item, sYear, bHasCustomDateRange) {
            // If a specific date range is selected, date range takes precedence
            if (bHasCustomDateRange || sYear === "ALL") {
                return true;
            }
            const targetYear = sYear === "CURRENT" ? this._currentYear : parseInt(sYear, 10);
            return this._getRecordYear(item.PurchaseReqnCreationDate) === targetYear;
        },

        /**
         * Filter matcher: PR Creation Date Range
         */
        _matchesPRDate: function (item, dFrom, dTo) {
            if (!dFrom) {
                return true;
            }
            const recDate = this._getRecordDate(item.PurchaseReqnCreationDate);
            if (!recDate) {
                return false;
            }
            const tFrom = new Date(dFrom).setHours(0, 0, 0, 0);
            const recTime = recDate.getTime();
            if (recTime < tFrom) {
                return false;
            }
            if (dTo) {
                const tTo = new Date(dTo).setHours(23, 59, 59, 999);
                if (recTime > tTo) {
                    return false;
                }
            }
            return true;
        },

        /**
         * Filter matcher: Search query
         */
        _matchesSearch: function (item, sSearch) {
            if (!sSearch) {
                return true;
            }
            const pr = (item.PurchaseRequisition || "").toLowerCase();
            const po = (item.PurchaseOrder || "").toLowerCase();
            const mat = (item.Material || "").toLowerCase();
            const txt = (item.PurchaseRequisitionItemText || "").toLowerCase();
            return pr.includes(sSearch) || po.includes(sSearch) || mat.includes(sSearch) || txt.includes(sSearch);
        },

        /**
         * Filter matcher: Plant
         */
        _matchesPlant: function (item, sPlant) {
            return !sPlant || (item.Plant || "").trim() === sPlant;
        },

        /**
         * Filter matcher: Purchasing Group
         */
        _matchesPurchasingGroup: function (item, sGroup) {
            return !sGroup || (item.PurchasingGroup || "").trim() === sGroup;
        },

        /**
         * Filter matcher: Material
         */
        _matchesMaterial: function (item, sMaterial) {
            if (!sMaterial) {
                return true;
            }
            const mat = (item.Material || "").toLowerCase();
            const txt = (item.PurchaseRequisitionItemText || "").toLowerCase();
            return mat.includes(sMaterial) || txt.includes(sMaterial);
        },

        /**
         * Filter matcher: Overall Status (PaymentStatus)
         */
        _matchesStatus: function (item, sStatus) {
            return !sStatus || (item.PaymentStatus || "").toUpperCase().trim() === sStatus;
        },

        /**
         * Filter matcher: Currency
         */
        _matchesCurrency: function (item, sCurrency) {
            if (!sCurrency) {
                return true;
            }
            const prCurr = (item.PurReqnItemCurrency || "").toUpperCase();
            const poCurr = (item.DocumentCurrency || "").toUpperCase();
            const irCurr = (item.Currency || "").toUpperCase();
            return prCurr === sCurrency || poCurr === sCurrency || irCurr === sCurrency;
        },

        /**
         * Builds list of human-readable descriptions of active filters
         * @param {object} c filter criteria
         * @returns {string[]} descriptions
         */
        _buildActiveFilterTexts: function (c) {
            const aTexts = [];
            if (c.prFrom) {
                const sFromStr = formatter.formatDate(c.prFrom);
                const sToStr = c.prTo ? formatter.formatDate(c.prTo) : "...";
                aTexts.push(`Tgl PR: ${sFromStr} s/d ${sToStr}`);
            } else if (c.year === "CURRENT") {
                aTexts.push(`Tahun: ${this._currentYear} (Tahun Berjalan)`);
            } else if (c.year !== "ALL") {
                aTexts.push(`Tahun: ${c.year}`);
            }

            if (c.search) {
                aTexts.push(`Pencarian: "${c.search}"`);
            }
            if (c.plant) {
                aTexts.push(`Plant: ${c.plant}`);
            }
            if (c.pGroup) {
                aTexts.push(`Purchasing Group: ${c.pGroup}`);
            }
            if (c.material) {
                aTexts.push(`Material: "${c.material}"`);
            }
            if (c.status) {
                aTexts.push(`Payment Status: ${c.status}`);
            }
            if (c.currency) {
                aTexts.push(`Mata Uang: ${c.currency}`);
            }
            return aTexts;
        },

        /**
         * Determines the human-readable period label for the highlight card
         */
        _getPeriodLabel: function (bHasCustomDateRange, sYear, bHasMultipleFilters) {
            let sLabel = `Tahun Berjalan (${this._currentYear})`;
            if (bHasCustomDateRange) {
                sLabel = "Rentang Tanggal Terfilter";
            } else if (sYear === "ALL") {
                sLabel = "Semua Periode";
            } else if (sYear !== "CURRENT") {
                sLabel = `Tahun ${sYear}`;
            }
            if (bHasMultipleFilters) {
                sLabel += " (Terfilter)";
            }
            return sLabel;
        },

        /**
         * PR Open: kolom IsClosed tidak sama dengan 'X'
         */
        _isPROpen: function (item) {
            return String(item.IsClosed ?? "").trim().toUpperCase() !== "X";
        },

        /**
         * PO Open: kolom IsDeliveryCompleted tidak sama dengan 'X'
         */
        _isPOOpen: function (item) {
            const rawVal = item.IsDeliveryCompleted !== undefined ? item.IsDeliveryCompleted : item.IsCompletelyDelivered;
            return String(rawVal ?? "").trim().toUpperCase() !== "X";
        },

        /**
         * GR Pending: kolom GRDocument masih kosong
         */
        _isGRPending: function (item) {
            return String(item.GRDocument ?? "").trim() === "";
        },

        /**
         * Invoice Pending: kolom PaymentStatus sama dengan 'Pending Invoice'
         */
        _isInvoicePending: function (item) {
            return String(item.PaymentStatus ?? "").trim().toLowerCase() === "pending invoice";
        },

        /**
         * Filter matcher: Highlight tile (ALL | PR_OPEN | PO_OPEN | GR_PENDING | INVOICE_PENDING)
         */
        _matchesHighlight: function (item, sHighlight) {
            const mMatchers = {
                PR_OPEN: () => this._isPROpen(item),
                PO_OPEN: () => this._isPOOpen(item),
                GR_PENDING: () => this._isGRPending(item),
                INVOICE_PENDING: () => this._isInvoicePending(item)
            };
            return mMatchers[sHighlight] ? mMatchers[sHighlight]() : true;
        },

        /**
         * Computes and writes highlight metrics to the view model.
         * Counts are based on the filter bar result (before the highlight filter),
         * so the tile numbers stay stable while switching between highlights:
         * - Total PR Document: total filtered records (default: current year)
         * - Highlight PR Open: IsClosed !== 'X'
         * - Highlight PO Open: IsDeliveryCompleted !== 'X'
         * - Highlight GR Pending: GRDocument kosong
         * - Highlight Invoice Pending: PaymentStatus === 'Pending Invoice'
         */
        _updateHighlightMetrics: function (oViewModel, aFiltered, sYear, bHasCustomDateRange, bHasMultipleFilters) {
            let nPROpen = 0;
            let nPOOpen = 0;
            let nGRPending = 0;
            let nInvoicePending = 0;

            aFiltered.forEach((item) => {
                if (this._isPROpen(item)) {
                    nPROpen++;
                }
                if (this._isPOOpen(item)) {
                    nPOOpen++;
                }
                if (this._isGRPending(item)) {
                    nGRPending++;
                }
                if (this._isInvoicePending(item)) {
                    nInvoicePending++;
                }
            });

            const nTotalPR = aFiltered.length;
            const sPeriodLabel = this._getPeriodLabel(bHasCustomDateRange, sYear, bHasMultipleFilters);

            oViewModel.setProperty("/kpiTotal", nTotalPR);
            oViewModel.setProperty("/kpiPROpen", nPROpen);
            oViewModel.setProperty("/kpiPOOpen", nPOOpen);
            oViewModel.setProperty("/kpiGRPending", nGRPending);
            oViewModel.setProperty("/kpiInvoicePending", nInvoicePending);

            oViewModel.setProperty("/highlightTotalPR", nTotalPR);
            oViewModel.setProperty("/highlightPeriodLabel", sPeriodLabel);
        },

        /**
         * Computes day difference (valA - valB) normalized to calendar days
         * @param {Date|string|null} valA minuend date
         * @param {Date|string|null} valB subtrahend date
         * @returns {number|null} whole-day difference or null if any date missing
         */
        _getDayDiff: function (valA, valB) {
            const dA = this._getRecordDate(valA);
            const dB = this._getRecordDate(valB);
            if (!dA || !dB) {
                return null;
            }
            const utcA = Date.UTC(dA.getFullYear(), dA.getMonth(), dA.getDate());
            const utcB = Date.UTC(dB.getFullYear(), dB.getMonth(), dB.getDate());
            return Math.round((utcA - utcB) / 86400000);
        },

        _getCreationDateValue: function (item) {
            return item.CreationDate || item.creationdate || item.PurchaseReqnCreationDate;
        },

        /**
         * Checks whether a record belongs to the requested PR to GR Aging bucket:
         * - 0_7   : selisih CreationDate - PurgDocPriceDate <= 7 hari
         * - 8_14  : selisih PostingDate - DeliveryDate 8 - 14 hari
         * - 15_30 : selisih PostingDate - DeliveryDate 15 - 30 hari
         * - GT_30 : selisih PostingDate - DeliveryDate > 30 hari
         */
        _matchesAgingBucket: function (item, sBucket) {
            if (!sBucket) {
                return true;
            }
            if (sBucket === "0_7") {
                const nPriceDiff = this._getDayDiff(
                    this._getCreationDateValue(item),
                    item.PurgDocPriceDate || item.purgDocPriceDate
                );
                return nPriceDiff !== null && Math.abs(nPriceDiff) <= 7;
            }
            const nGrDiff = this._getDayDiff(
                item.PostingDate || item.postingDate,
                item.DeliveryDate || item.deliveryDate
            );
            if (nGrDiff === null) {
                return false;
            }
            if (sBucket === "8_14") {
                return nGrDiff >= 8 && nGrDiff <= 14;
            }
            if (sBucket === "15_30") {
                return nGrDiff >= 15 && nGrDiff <= 30;
            }
            if (sBucket === "GT_30") {
                return nGrDiff > 30;
            }
            return true;
        },

        _getAgingLabel: function (sBucket) {
            const mLabels = {
                "0_7": "0 - 7 days",
                "8_14": "8 - 14 days",
                "15_30": "15 - 30 days",
                "GT_30": ">30 days"
            };
            return mLabels[sBucket] || "";
        },

        /**
         * Updates the 4 vertical bars & Y-axis ticks for the PR to GR Aging chart
         */
        _updateAgingChart: function (oViewModel, aRecords, sSelectedAging) {
            let n0to7 = 0;
            let n8to14 = 0;
            let n15to30 = 0;
            let nGt30 = 0;

            aRecords.forEach((item) => {
                if (this._matchesAgingBucket(item, "0_7")) {
                    n0to7++;
                }
                if (this._matchesAgingBucket(item, "8_14")) {
                    n8to14++;
                }
                if (this._matchesAgingBucket(item, "15_30")) {
                    n15to30++;
                }
                if (this._matchesAgingBucket(item, "GT_30")) {
                    nGt30++;
                }
            });

            const nMaxRaw = Math.max(n0to7, n8to14, n15to30, nGt30, 0);
            let nMaxTick = 4;
            if (nMaxRaw > 0) {
                nMaxTick = nMaxRaw % 2 === 0 ? nMaxRaw : nMaxRaw + 1;
            }
            const fnHeight = (nCount) => (nCount > 0 ? `${Math.max(8, Math.round((nCount / nMaxTick) * 120))}px` : "0px");

            oViewModel.setProperty("/agingChart", {
                maxTick: nMaxTick,
                midTick: Math.round(nMaxTick / 2),
                bar0to7: { count: n0to7, height: fnHeight(n0to7) },
                bar8to14: { count: n8to14, height: fnHeight(n8to14) },
                bar15to30: { count: n15to30, height: fnHeight(n15to30) },
                barGt30: { count: nGt30, height: fnHeight(nGt30) }
            });

            const nTotalCategorized = n0to7 + n8to14 + n15to30 + nGt30;
            const mShortLabels = {
                "0_7": "0 - 7 days",
                "8_14": "8 - 14 days",
                "15_30": "15 - 30 days",
                "GT_30": ">30 days"
            };
            oViewModel.setProperty("/agingChartSummary", `${nTotalCategorized} Dokumen`);
            oViewModel.setProperty("/agingActiveLabel", sSelectedAging ? `Filter: ${mShortLabels[sSelectedAging] || sSelectedAging}` : "");
        },

        /**
         * Classifies a record into one of the 5 Process Status Overview categories:
         * - PR Only: PurchaseOrder empty
         * - PO Created: PurchaseOrder filled, GRDocument empty
         * - GR Posted: GRDocument filled, IRDocument empty
         * - Invoiced Posted: IRDocument filled, PurchaseOrderAmount empty / 0
         * - Paid: PurchaseOrderAmount > 0 (paid)
         */
        _classifyProcessStatus: function (item) {
            const hasPO = String(item.PurchaseOrder ?? "").trim() !== "";
            const hasGR = String(item.GRDocument ?? "").trim() !== "";
            const hasIR = String(item.IRDocument ?? "").trim() !== "";
            const rawAmount = item.PurchaseOrderAmount;
            const hasPaidAmount = rawAmount !== null &&
                rawAmount !== undefined &&
                String(rawAmount).trim() !== "" &&
                Number(rawAmount) > 0;

            if (!hasPO) {
                return "PR_ONLY";
            }
            if (!hasGR) {
                return "PO_CREATED";
            }
            if (!hasIR) {
                return "GR_POSTED";
            }
            if (!hasPaidAmount) {
                return "INVOICED_POSTED";
            }
            return "PAID";
        },

        /**
         * Builds the Donut SVG markup with hollow center showing total PR
         */
        _buildProcessDonutSvg: function (aCategories, nTotal) {
            const nRadius = 64;
            const nCirc = 2 * Math.PI * nRadius;
            let sCircles = "";

            if (nTotal <= 0) {
                sCircles = `<circle cx="90" cy="90" r="${nRadius}" fill="transparent" class="donutEmptyRing" stroke-width="28"></circle>`;
            } else {
                const nNonZeroCount = aCategories.filter((cat) => cat.count > 0).length;
                let nOffset = 0;
                aCategories.forEach((cat) => {
                    if (cat.count <= 0) {
                        return;
                    }
                    const nDash = (cat.count / nTotal) * nCirc;
                    const nGap = nNonZeroCount > 1 && nDash > 3 ? 1.5 : 0;
                    const nVisible = Math.max(0.5, nDash - nGap);
                    sCircles += [
                        `<circle cx="90" cy="90" r="${nRadius}" fill="transparent"`,
                        `stroke="${cat.color}" stroke-width="28"`,
                        `stroke-dasharray="${nVisible.toFixed(2)} ${nCirc.toFixed(2)}"`,
                        `stroke-dashoffset="${(-nOffset).toFixed(2)}"`,
                        "transform=\"rotate(-90 90 90)\">",
                        `<title>${cat.label}: ${cat.count} PR (${cat.percentText})</title></circle>`
                    ].join(" ");
                    nOffset += nDash;
                });
            }

            return [
                "<div class=\"processDonutWrap\">",
                "<svg class=\"processDonutSvgEl\" viewBox=\"0 0 180 180\" role=\"img\" aria-label=\"Process Status Overview\">",
                sCircles,
                "<circle cx=\"90\" cy=\"90\" r=\"48\" class=\"donutCenterHole\"></circle>",
                `<text x="90" y="86" text-anchor="middle" class="donutCenterCount">${nTotal}</text>`,
                "<text x=\"90\" y=\"106\" text-anchor=\"middle\" class=\"donutCenterLabel\">Total PR</text>",
                "</svg></div>"
            ].join("");
        },

        /**
         * Updates Process Status Overview donut chart & right-side legend percentages
         */
        _updateProcessStatusChart: function (oViewModel, aRecords) {
            const mCounts = {
                PR_ONLY: 0,
                PO_CREATED: 0,
                GR_POSTED: 0,
                INVOICED_POSTED: 0,
                PAID: 0
            };

            aRecords.forEach((item) => {
                const sKey = this._classifyProcessStatus(item);
                mCounts[sKey]++;
            });

            const nTotal = aRecords.length;
            const aSpecs = [
                { key: "PR_ONLY", label: "PR only", color: "#6a6d70", state: "None" },
                { key: "PO_CREATED", label: "PO created", color: "#0a6ed1", state: "Information" },
                { key: "GR_POSTED", label: "GR posted", color: "#00838f", state: "Information" },
                { key: "INVOICED_POSTED", label: "Invoiced posted", color: "#e9730c", state: "Warning" },
                { key: "PAID", label: "Paid", color: "#2b7c2b", state: "Success" }
            ];

            const aCategories = aSpecs.map((spec) => {
                const nCount = mCounts[spec.key];
                const fPct = nTotal > 0 ? (nCount / nTotal) * 100 : 0;
                const sPct = `${fPct.toFixed(1)}%`;
                return {
                    key: spec.key,
                    label: spec.label,
                    color: spec.color,
                    state: spec.state,
                    count: nCount,
                    countText: `${nCount} PR`,
                    percentText: sPct,
                    dotHtml: `<span class="processLegendDot" style="background-color:${spec.color};"></span>`
                };
            });

            oViewModel.setProperty("/processChart", {
                totalPR: nTotal,
                svgHtml: this._buildProcessDonutSvg(aCategories, nTotal),
                items: aCategories
            });
        },

        /**
         * Applies all search and filter criteria and updates the highlight summary
         */
        _applyFiltersAndPagination: function () {
            const oViewModel = this._getViewModel();
            if (!oViewModel) {
                return;
            }

            const sSearch = String(oViewModel.getProperty("/searchQuery") || "").trim().toLowerCase();
            const sYear = String(oViewModel.getProperty("/selectedYear") || "CURRENT");
            const dPRFrom = oViewModel.getProperty("/prDateFrom");
            const dPRTo = oViewModel.getProperty("/prDateTo");
            const sPlant = String(oViewModel.getProperty("/selectedPlant") || "");
            const sPGroup = String(oViewModel.getProperty("/selectedPurchasingGroup") || "");
            const sMaterial = String(oViewModel.getProperty("/selectedMaterial") || "").trim().toLowerCase();
            const sStatus = String(oViewModel.getProperty("/selectedStatus") || "").toUpperCase();
            const sCurrency = String(oViewModel.getProperty("/selectedCurrency") || "").toUpperCase();

            const bHasCustomDateRange = !!dPRFrom;
            const aActiveFilterTexts = this._buildActiveFilterTexts({
                search: sSearch,
                year: sYear,
                prFrom: dPRFrom,
                prTo: dPRTo,
                plant: sPlant,
                pGroup: sPGroup,
                material: sMaterial,
                status: sStatus,
                currency: sCurrency
            });

            // Filter the dataset using all filter bar criteria
            const aBaseRecords = this._allRecords.filter((item) =>
                this._matchesYear(item, sYear, bHasCustomDateRange) &&
                this._matchesPRDate(item, dPRFrom, dPRTo) &&
                this._matchesSearch(item, sSearch) &&
                this._matchesPlant(item, sPlant) &&
                this._matchesPurchasingGroup(item, sPGroup) &&
                this._matchesMaterial(item, sMaterial) &&
                this._matchesStatus(item, sStatus) &&
                this._matchesCurrency(item, sCurrency)
            );

            // Update highlight summary (counts based on filter bar result)
            this._updateHighlightMetrics(
                oViewModel,
                aBaseRecords,
                sYear,
                bHasCustomDateRange,
                aActiveFilterTexts.length > 1
            );

            // Update Process Status Overview donut chart based on filter bar result
            this._updateProcessStatusChart(oViewModel, aBaseRecords);

            // Apply the selected highlight tile (PR Open / PO Open) on top of the filter bar result
            const sHighlight = String(oViewModel.getProperty("/selectedHighlight") || "ALL");
            const aHighlightRecords = aBaseRecords.filter((item) => this._matchesHighlight(item, sHighlight));

            // Update PR to GR Aging chart counts based on active filter bar + highlight selection
            const sSelectedAging = String(oViewModel.getProperty("/selectedAging") || "");
            this._updateAgingChart(oViewModel, aHighlightRecords, sSelectedAging);

            // Apply selected aging bar filter
            this._filteredRecords = sSelectedAging
                ? aHighlightRecords.filter((item) => this._matchesAgingBucket(item, sSelectedAging))
                : aHighlightRecords;
            oViewModel.setProperty("/totalCount", this._filteredRecords.length);

            const mHighlightTexts = {
                PR_OPEN: "Highlight: PR Open (IsClosed <> 'X')",
                PO_OPEN: "Highlight: PO Open (IsDeliveryCompleted <> 'X')",
                GR_PENDING: "Highlight: GR Pending (GR Document kosong)",
                INVOICE_PENDING: "Highlight: Invoice Pending (PaymentStatus = Pending Invoice)"
            };
            if (mHighlightTexts[sHighlight]) {
                aActiveFilterTexts.push(mHighlightTexts[sHighlight]);
            }
            if (sSelectedAging) {
                aActiveFilterTexts.push(`PR to GR Aging: ${this._getAgingLabel(sSelectedAging)}`);
            }

            const bHasActiveFilter = aActiveFilterTexts.length > 0;
            oViewModel.setProperty("/hasActiveFilter", bHasActiveFilter);
            oViewModel.setProperty("/activeFilterText", bHasActiveFilter ? `Filter Aktif: ${aActiveFilterTexts.join(" | ")}` : "");

            // Reset to page 1 and paginate
            oViewModel.setProperty("/currentPage", 1);
            this._paginate();
        },

        /**
         * Slices data for the current page and updates pagination buttons
         */
        _paginate: function () {
            const oViewModel = this._getViewModel();
            const oTableModel = this.getView().getModel("tableModel");
            if (!oViewModel || !oTableModel) {
                return;
            }

            const nPageSize = parseInt(String(oViewModel.getProperty("/pageSize") || "50"), 10);
            const nTotalCount = this._filteredRecords.length;
            const nTotalPages = Math.max(1, Math.ceil(nTotalCount / nPageSize));
            let nCurrentPage = parseInt(String(oViewModel.getProperty("/currentPage") || "1"), 10);

            if (nCurrentPage < 1) {
                nCurrentPage = 1;
            }
            if (nCurrentPage > nTotalPages) {
                nCurrentPage = nTotalPages;
            }

            const nStartIndex = (nCurrentPage - 1) * nPageSize;
            const nEndIndex = Math.min(nStartIndex + nPageSize, nTotalCount);

            // Slice items and assign sequential rowNumber (1, 2, ... 50; 51, 52...)
            const aPageItems = this._filteredRecords.slice(nStartIndex, nEndIndex).map((item, idx) =>
                Object.assign({}, item, { rowNumber: nStartIndex + idx + 1 })
            );

            oTableModel.setProperty("/displayedItems", aPageItems);

            // Generate numbered page buttons (up to 7 visible around current)
            const aButtons = [];
            const nMaxButtons = 7;
            let nStartPage = Math.max(1, nCurrentPage - Math.floor(nMaxButtons / 2));
            let nEndPage = nStartPage + nMaxButtons - 1;

            if (nEndPage > nTotalPages) {
                nEndPage = nTotalPages;
                nStartPage = Math.max(1, nEndPage - nMaxButtons + 1);
            }

            for (let p = nStartPage; p <= nEndPage; p++) {
                aButtons.push({
                    page: p,
                    active: p === nCurrentPage
                });
            }

            oViewModel.setProperty("/currentPage", nCurrentPage);
            oViewModel.setProperty("/totalPages", nTotalPages);
            oViewModel.setProperty("/pageStart", nTotalCount > 0 ? nStartIndex + 1 : 0);
            oViewModel.setProperty("/pageEnd", nEndIndex);
            oViewModel.setProperty("/hasPrev", nCurrentPage > 1);
            oViewModel.setProperty("/hasNext", nCurrentPage < nTotalPages);
            oViewModel.setProperty("/pageButtons", aButtons);
        },

        /**
         * User clicks "Terapkan Filter" in Filter Bar
         */
        onApplyFilters: function () {
            this._applyFiltersAndPagination();
        },

        /**
         * Resets all search and filter criteria to Default (Current Year)
         */
        onResetFilters: function () {
            const oViewModel = this._getViewModel();
            if (oViewModel) {
                oViewModel.setProperty("/searchQuery", "");
                oViewModel.setProperty("/selectedYear", "CURRENT");
                oViewModel.setProperty("/prDateFrom", null);
                oViewModel.setProperty("/prDateTo", null);
                oViewModel.setProperty("/selectedPlant", "");
                oViewModel.setProperty("/selectedPurchasingGroup", "");
                oViewModel.setProperty("/selectedMaterial", "");
                oViewModel.setProperty("/selectedStatus", "");
                oViewModel.setProperty("/selectedCurrency", "");
                oViewModel.setProperty("/selectedAging", "");
                oViewModel.setProperty("/selectedHighlight", "ALL");
            }

            this._applyFiltersAndPagination();
            MessageToast.show(`Filter telah direset ke default Tahun Berjalan (${this._currentYear}).`);
        },

        /**
         * Fast live search on table toolbar
         */
        onLiveSearchTable: function (oEvent) {
            const oSearchField = oEvent.getSource();
            const sVal = (oSearchField instanceof SearchField ? oSearchField.getValue() : "").trim();
            const oViewModel = this._getViewModel();
            if (oViewModel) {
                oViewModel.setProperty("/searchQuery", sVal);
            }
            this._applyFiltersAndPagination();
        },

        /**
         * Pagination Controls
         */
        onFirstPage: function () {
            const oViewModel = this._getViewModel();
            if (oViewModel) {
                oViewModel.setProperty("/currentPage", 1);
                this._paginate();
            }
        },

        onPrevPage: function () {
            const oViewModel = this._getViewModel();
            if (oViewModel) {
                const nCur = parseInt(String(oViewModel.getProperty("/currentPage")), 10);
                if (nCur > 1) {
                    oViewModel.setProperty("/currentPage", nCur - 1);
                    this._paginate();
                }
            }
        },

        onNextPage: function () {
            const oViewModel = this._getViewModel();
            if (oViewModel) {
                const nCur = parseInt(String(oViewModel.getProperty("/currentPage")), 10);
                const nTotal = parseInt(String(oViewModel.getProperty("/totalPages")), 10);
                if (nCur < nTotal) {
                    oViewModel.setProperty("/currentPage", nCur + 1);
                    this._paginate();
                }
            }
        },

        onLastPage: function () {
            const oViewModel = this._getViewModel();
            if (oViewModel) {
                const nTotal = parseInt(String(oViewModel.getProperty("/totalPages")), 10);
                oViewModel.setProperty("/currentPage", nTotal);
                this._paginate();
            }
        },

        onJumpToPage: function (oEvent) {
            const oBtn = oEvent.getSource();
            if (!(oBtn instanceof Button)) {
                return;
            }
            const nTarget = parseInt(oBtn.getText(), 10);
            const oViewModel = this._getViewModel();
            if (oViewModel && !isNaN(nTarget)) {
                oViewModel.setProperty("/currentPage", nTarget);
                this._paginate();
            }
        },

        onChangePageSize: function (oEvent) {
            const oSelect = oEvent.getSource();
            const oViewModel = this._getViewModel();
            if (!(oSelect instanceof Select) || !oViewModel) {
                return;
            }

            const sKey = oSelect.getSelectedKey();
            const nSize = parseInt(sKey, 10) || 50;
            oViewModel.setProperty("/pageSize", sKey);
            oViewModel.setProperty("/currentPage", 1);
            this._paginate();

            MessageToast.show(`Pagination diatur ke ${nSize} data per layar.`);
        },

        /**
         * KPI Tiles press: filters the table by the selected highlight.
         * - Total PR Document: show all (removes highlight filter)
         * - PR Open / PO Open: show only matching rows; clicking the active tile again removes the filter
         */
        onKpiTilePress: function (oEvent) {
            const oTile = oEvent.getSource();
            if (!(oTile instanceof GenericTile)) {
                return;
            }

            const oFilterData = oTile.getCustomData().find((cd) => cd.getKey() === "filterKey");
            let sKey = oFilterData ? oFilterData.getValue() : "ALL";

            const oViewModel = this._getViewModel();
            if (!oViewModel) {
                return;
            }

            // Toggle: clicking the already active highlight returns to all data
            if (sKey === oViewModel.getProperty("/selectedHighlight")) {
                sKey = "ALL";
            }
            oViewModel.setProperty("/selectedHighlight", sKey);
            this._applyFiltersAndPagination();

            const nCount = this._filteredRecords.length;
            const mMessages = {
                PR_OPEN: `Menampilkan ${nCount} PR Open (IsClosed != 'X').`,
                PO_OPEN: `Menampilkan ${nCount} PO Open (IsDeliveryCompleted != 'X').`,
                GR_PENDING: `Menampilkan ${nCount} GR Pending (GR Document kosong).`,
                INVOICE_PENDING: `Menampilkan ${nCount} Invoice Pending (PaymentStatus = Pending Invoice).`
            };
            MessageToast.show(mMessages[sKey] || `Menampilkan semua ${nCount} PR Document.`);
        },

        /**
         * PR to GR Aging bar press: toggles the aging bucket filter on the table.
         */
        onAgingBarPress: function (oBarControl) {
            if (!oBarControl || typeof oBarControl.getCustomData !== "function") {
                return;
            }
            const oAgingData = oBarControl.getCustomData().find((cd) => cd.getKey() === "agingKey");
            const sClickedKey = oAgingData ? String(oAgingData.getValue()) : "";
            if (!sClickedKey) {
                return;
            }

            const oViewModel = this._getViewModel();
            if (!oViewModel) {
                return;
            }

            const sCurrent = String(oViewModel.getProperty("/selectedAging") || "");
            const sNext = sCurrent === sClickedKey ? "" : sClickedKey;
            oViewModel.setProperty("/selectedAging", sNext);
            this._applyFiltersAndPagination();

            const nCount = this._filteredRecords.length;
            if (sNext) {
                MessageToast.show(`Filter PR to GR Aging: ${this._getAgingLabel(sNext)} (${nCount} data).`);
            } else {
                MessageToast.show(`Filter PR to GR Aging dihapus (${nCount} data ditampilkan).`);
            }
        },

        /**
         * Clears the active PR to GR Aging chart filter
         */
        onClearAgingFilter: function () {
            const oViewModel = this._getViewModel();
            if (!oViewModel || !oViewModel.getProperty("/selectedAging")) {
                return;
            }
            oViewModel.setProperty("/selectedAging", "");
            this._applyFiltersAndPagination();
            MessageToast.show(`Filter PR to GR Aging dihapus (${this._filteredRecords.length} data).`);
        },

        /**
         * Resolves binding context from event source or its parents
         */
        _getBindingContextFromEvent: function (oEvent) {
            let oCurr = oEvent.getSource();
            while (oCurr) {
                if (typeof oCurr.getBindingContext === "function") {
                    const ctx = oCurr.getBindingContext("tableModel") || oCurr.getBindingContext();
                    if (ctx) {
                        return ctx;
                    }
                }
                oCurr = typeof oCurr.getParent === "function" ? oCurr.getParent() : null;
            }
            return null;
        },

        /**
         * Detail button: opens the PR item in the standard Fiori app
         * "Manage Purchase Requisitions" (#PurchaseRequisition-maintain) in a new browser tab
         */
        onOpenStandardPR: function (oEvent) {
            const oContext = this._getBindingContextFromEvent(oEvent);
            if (!oContext || typeof oContext.getObject !== "function") {
                MessageToast.show("Gagal membaca data baris.");
                return;
            }

            const oData = oContext.getObject();
            StandardPRNavigation.openInNewTab(
                this.getOwnerComponent(),
                oData.PurchaseRequisition,
                oData.PurchaseRequisitionItem
            );
        },

        /**
         * Matches document or item numbers ignoring leading zeros
         */
        _matchesDocRef: function (valA, valB) {
            const a = String(valA || "").trim();
            const b = String(valB || "").trim();
            return a !== "" && (a === b || a.replace(/^0+/, "") === b.replace(/^0+/, ""));
        },

        /**
         * Sets modal JSONModel data and opens the cached XML fragment dialog
         */
        _openModalDialog: function (sCacheProp, sFragmentName, sModelName, oData) {
            let oModel = this.getView().getModel(sModelName);
            if (!oModel) {
                oModel = new JSONModel();
                this.getView().setModel(oModel, sModelName);
            }
            oModel.setData(oData);

            if (!this[sCacheProp]) {
                this[sCacheProp] = Fragment.load({
                    id: this.getView().getId(),
                    name: sFragmentName,
                    controller: this
                }).then((oDialog) => {
                    this.getView().addDependent(oDialog);
                    return oDialog;
                });
            }

            this[sCacheProp].then((oDialog) => {
                oDialog.open();
            });
        },

        /**
         * Closes a cached modal dialog by property name
         */
        _closeModalDialog: function (sCacheProp) {
            if (this[sCacheProp]) {
                this[sCacheProp].then((oDialog) => {
                    oDialog.close();
                });
            }
        },

        /**
         * Opens PO List Modal Dialog for the selected PR and Line Item
         */
        onPressPO: function (oEvent) {
            const oContext = this._getBindingContextFromEvent(oEvent);
            if (!oContext || typeof oContext.getObject !== "function") {
                MessageToast.show("Gagal membaca data baris.");
                return;
            }

            const oRowData = oContext.getObject();
            const sPR = String(oRowData.PurchaseRequisition || "").trim();
            const sItem = String(oRowData.PurchaseRequisitionItem || "").trim();

            if (!sPR) {
                MessageToast.show("Nomor Purchase Requisition tidak ditemukan.");
                return;
            }

            // Find all matching records for this PR and Line Item
            let aRelatedPOs = (this._allRecords || []).filter((item) => {
                const prMatch = this._matchesDocRef(item.PurchaseRequisition, sPR);
                const posMatch = this._matchesDocRef(item.PurchaseRequisitionItem, sItem);
                const hasPO = item.PurchaseOrder && String(item.PurchaseOrder).trim() !== "" && item.PurchaseOrder !== "-";
                return prMatch && posMatch && hasPO;
            });

            // If not found in _allRecords but clicked row has PO, use clicked row
            if (aRelatedPOs.length === 0 && oRowData.PurchaseOrder && oRowData.PurchaseOrder !== "-") {
                aRelatedPOs = [oRowData];
            }

            this._openModalDialog("_pPODialog", "prpayment.projectprpayment.view.PODialog", "poModel", {
                prNumber: sPR,
                prItem: sItem,
                material: oRowData.Material || "-",
                materialText: oRowData.PurchaseRequisitionItemText || "-",
                plant: oRowData.Plant || "-",
                purchasingGroup: oRowData.PurchasingGroup || "-",
                poCount: aRelatedPOs.length,
                poList: aRelatedPOs
            });
        },

        /**
         * Closes PO List Modal Dialog
         */
        onClosePODialog: function () {
            this._closeModalDialog("_pPODialog");
        },

        /**
         * Opens GR List Modal Dialog referencing PO Number and Item displayed on the row
         */
        onPressGR: function (oEvent) {
            const oContext = this._getBindingContextFromEvent(oEvent);
            if (!oContext || typeof oContext.getObject !== "function") {
                MessageToast.show("Gagal membaca data baris.");
                return;
            }

            const oRowData = oContext.getObject();
            const sPO = String(oRowData.PurchaseOrder || "").trim();
            const sItem = String(oRowData.PurchaseOrderItem || oRowData.PurchaseRequisitionItem || "").trim();

            if (!sPO || sPO === "-") {
                MessageToast.show("Nomor Purchase Order referensi tidak ditemukan.");
                return;
            }

            let aRelatedGRs = (this._allRecords || []).filter((item) => {
                const poMatch = this._matchesDocRef(item.PurchaseOrder, sPO);
                const itemRef = item.PurchaseOrderItem || item.PurchaseRequisitionItem;
                const posMatch = !sItem || this._matchesDocRef(itemRef, sItem);
                const hasGR = item.GRDocument && String(item.GRDocument).trim() !== "" && item.GRDocument !== "-";
                return poMatch && posMatch && hasGR;
            });

            if (aRelatedGRs.length === 0 && oRowData.GRDocument && oRowData.GRDocument !== "-") {
                aRelatedGRs = [oRowData];
            }

            this._openModalDialog("_pGRDialog", "prpayment.projectprpayment.view.GRDialog", "grModel", {
                poNumber: sPO,
                itemNumber: sItem || "-",
                prNumber: oRowData.PurchaseRequisition || "-",
                material: oRowData.Material || "-",
                materialText: oRowData.PurchaseRequisitionItemText || "-",
                plant: oRowData.Plant || "-",
                purchasingGroup: oRowData.PurchasingGroup || "-",
                grCount: aRelatedGRs.length,
                grList: aRelatedGRs
            });
        },

        /**
         * Closes GR List Modal Dialog
         */
        onCloseGRDialog: function () {
            this._closeModalDialog("_pGRDialog");
        },

        /**
         * Opens IR / GR List Modal Dialog referencing GR Document and Item displayed on the row
         */
        onPressIR: function (oEvent) {
            const oContext = this._getBindingContextFromEvent(oEvent);
            if (!oContext || typeof oContext.getObject !== "function") {
                MessageToast.show("Gagal membaca data baris.");
                return;
            }

            const oRowData = oContext.getObject();
            const sGR = String(oRowData.GRDocument || "").trim();
            const sItem = String(
                oRowData.GRDocumentItem || oRowData.MaterialDocumentItem || oRowData.PurchaseRequisitionItem || ""
            ).trim();

            if (!sGR || sGR === "-") {
                MessageToast.show("Nomor GR Document referensi tidak ditemukan.");
                return;
            }

            let aRelatedIRs = (this._allRecords || []).filter((item) => {
                const grMatch = this._matchesDocRef(item.GRDocument, sGR);
                const itemRef = item.GRDocumentItem || item.MaterialDocumentItem || item.PurchaseRequisitionItem;
                const posMatch = !sItem || this._matchesDocRef(itemRef, sItem);
                const hasGR = item.GRDocument && String(item.GRDocument).trim() !== "" && item.GRDocument !== "-";
                return grMatch && posMatch && hasGR;
            });

            if (aRelatedIRs.length === 0 && oRowData.GRDocument && oRowData.GRDocument !== "-") {
                aRelatedIRs = [oRowData];
            }

            this._openModalDialog("_pIRDialog", "prpayment.projectprpayment.view.IRDialog", "irModel", {
                grNumber: sGR,
                itemNumber: sItem || "-",
                poNumber: oRowData.PurchaseOrder || "-",
                prNumber: oRowData.PurchaseRequisition || "-",
                material: oRowData.Material || "-",
                materialText: oRowData.PurchaseRequisitionItemText || "-",
                plant: oRowData.Plant || "-",
                purchasingGroup: oRowData.PurchasingGroup || "-",
                irCount: aRelatedIRs.length,
                irList: aRelatedIRs
            });
        },

        /**
         * Closes IR List Modal Dialog
         */
        onCloseIRDialog: function () {
            this._closeModalDialog("_pIRDialog");
        },

        /**
         * View Settings Dialog (Sort & Group)
         */
        onOpenViewSettings: function () {
            if (!this._pViewSettingsDialog) {
                this._pViewSettingsDialog = Fragment.load({
                    id: this.getView().getId(),
                    name: "prpayment.projectprpayment.view.ViewSettingsDialog",
                    controller: this
                }).then((oDialog) => {
                    this.getView().addDependent(oDialog);
                    return oDialog;
                });
            }

            this._pViewSettingsDialog.then((oDialog) => oDialog.open());
        },

        onConfirmViewSettings: function (oEvent) {
            const mParams = oEvent.getParameters();

            if (mParams.sortItem) {
                const sKey = mParams.sortItem.getKey();
                const bDesc = mParams.sortDescending ?? false;

                this._filteredRecords.sort((a, b) => {
                    const valA = a[sKey];
                    const valB = b[sKey];
                    if (valA === valB) {
                        return 0;
                    }
                    if (valA === undefined || valA === null) {
                        return bDesc ? 1 : -1;
                    }
                    if (valB === undefined || valB === null) {
                        return bDesc ? -1 : 1;
                    }
                    if (valA < valB) {
                        return bDesc ? 1 : -1;
                    }
                    return bDesc ? -1 : 1;
                });

                this._paginate();
            }
        },

        /**
         * Exports all filtered data of current year/filter to Excel
         */
        onExportExcel: function () {
            if (this._filteredRecords.length === 0) {
                MessageToast.show("Tidak ada data untuk diekspor");
                return;
            }

            const aCols = [
                { label: "No.", property: "rowNumber", type: EdmType.Number, scale: 0, width: 6 },
                { label: "Nomor PR", property: "PurchaseRequisition", type: EdmType.String, width: 14 },
                { label: "Item PR", property: "PurchaseRequisitionItem", type: EdmType.String, width: 10 },
                { label: "Tanggal PR", property: "PurchaseReqnCreationDate", type: EdmType.Date, format: "dd/mm/yyyy", width: 14 },
                { label: "Material", property: "Material", type: EdmType.String, width: 18 },
                { label: "Deskripsi Material", property: "PurchaseRequisitionItemText", type: EdmType.String, width: 30 },
                { label: "Plant", property: "Plant", type: EdmType.String, width: 10 },
                { label: "Purchasing Group", property: "PurchasingGroup", type: EdmType.String, width: 12 },
                { label: "Kuantitas PR", property: "PRQuantity", type: EdmType.Number, scale: 3, width: 14 },
                { label: "Satuan PR", property: "PRUnit", type: EdmType.String, width: 10 },
                { label: "Harga PR", property: "PurchaseRequisitionPrice", type: EdmType.Currency, unitProperty: "PurReqnItemCurrency", width: 18 },
                { label: "Mata Uang PR", property: "PurReqnItemCurrency", type: EdmType.String, width: 10 },
                { label: "Nomor PO", property: "PurchaseOrder", type: EdmType.String, width: 14 },
                { label: "Kuantitas PO", property: "POQuantity", type: EdmType.Number, scale: 3, width: 14 },
                { label: "Satuan PO", property: "POUnit", type: EdmType.String, width: 10 },
                { label: "Nilai Bersih PO", property: "NetAmount", type: EdmType.Currency, unitProperty: "DocumentCurrency", width: 18 },
                { label: "Mata Uang PO", property: "DocumentCurrency", type: EdmType.String, width: 10 },
                { label: "Dokumen GR", property: "GRDocument", type: EdmType.String, width: 14 },
                { label: "Kuantitas GR", property: "GRQuantity", type: EdmType.Number, scale: 3, width: 14 },
                { label: "Satuan GR", property: "GRUnit", type: EdmType.String, width: 10 },
                { label: "Dokumen IR", property: "IRDocument", type: EdmType.String, width: 14 },
                { label: "Nilai Tagihan PO", property: "PurchaseOrderAmount", type: EdmType.Currency, unitProperty: "Currency", width: 18 },
                { label: "Mata Uang Tagihan", property: "Currency", type: EdmType.String, width: 10 },
                { label: "Tanggal Posting", property: "PostingDate", type: EdmType.Date, format: "dd/mm/yyyy", width: 14 },
                { label: "Status Pembayaran", property: "PaymentStatus", type: EdmType.String, width: 16 },
                { label: "Hari Terbuka (Day Open)", property: "DayOpen", type: EdmType.Number, scale: 0, width: 14 }
            ];

            // Export array of filtered records
            const oSheet = new Spreadsheet({
                workbook: {
                    columns: aCols,
                    context: {
                        sheetName: "PR to Payment"
                    }
                },
                dataSource: this._filteredRecords.map((item, idx) => Object.assign({}, item, { rowNumber: idx + 1 })),
                fileName: `Laporan_PR_to_Payment_${this._currentYear}_${new Date().toISOString().slice(0, 10)}.xlsx`,
                worker: false
            });

            oSheet.build()
                .then(() => {
                    MessageToast.show("File Excel berhasil diunduh.");
                })
                .catch(() => {
                    MessageToast.show("Gagal mengekspor file Excel.");
                })
                .finally(() => {
                    oSheet.destroy();
                });
        },

        /**
         * Refreshes data from OData Service
         */
        onRefresh: function () {
            MessageToast.show("Memperbarui data dari server...");
            this._loadDataFromOData();
        }
    });
});
