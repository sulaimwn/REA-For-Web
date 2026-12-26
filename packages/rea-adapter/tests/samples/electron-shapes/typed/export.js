"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.exportAll = exportAll;
const node_fs_1 = require("node:fs");
const archiver_1 = __importDefault(require("archiver"));
async function exportAll() {
    const zip = (0, archiver_1.default)('zip');
    zip.pipe((0, node_fs_1.createWriteStream)('all.zip'));
    await zip.finalize();
}
