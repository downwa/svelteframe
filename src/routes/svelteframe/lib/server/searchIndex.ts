import MiniSearch, { type Options } from 'minisearch';
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'fs';
import { dirname } from 'path';

/**
 * A generic wrapper around MiniSearch designed for text documents.
 * Persists the index to disk.
 */
export class DocumentIndex {
    private miniSearch: MiniSearch;
    private indexPath: string;
    private options: Options;

    constructor(indexPath: string, options?: Options) {
        this.indexPath = indexPath;
        this.options = options || {
            fields: ['title', 'content', 'filename'],
            storeFields: ['title', 'content', 'filename', 'pageNumber', 'path'],
            idField: 'id',
            searchOptions: {
                boost: { title: 3, filename: 2 },
                fuzzy: 0.2,
                prefix: true
            }
        };

        this.miniSearch = new MiniSearch(this.options);
        this.load();
    }

    /**
     * Loads the index from disk if it exists.
     */
    public load() {
        if (existsSync(this.indexPath)) {
            try {
                const data = readFileSync(this.indexPath, 'utf-8');
                // We must use the exact same options that were used for serialization
                this.miniSearch = MiniSearch.loadJSON(data, this.options);
            } catch (e: any) {
                console.error(`[DocumentIndex] Failed to load index from ${this.indexPath}:`, e.message);
                // If loading fails due to option mismatch or corruption, delete the file so we can start fresh
                if (existsSync(this.indexPath)) {
                    try {
                        rmSync(this.indexPath);
                        console.log(`[DocumentIndex] Deleted corrupt/mismatched index file: ${this.indexPath}`);
                    } catch (err) { }
                }
            }
        } else {
            console.log(`[DocumentIndex] No existing index found at ${this.indexPath}. Starting fresh.`);
        }
    }

    /**
     * Saves the current index to disk.
     */
    public save() {
        try {
            const dir = dirname(this.indexPath);
            if (!existsSync(dir)) {
                mkdirSync(dir, { recursive: true });
            }
            const json = this.miniSearch.toJSON();
            writeFileSync(this.indexPath, JSON.stringify(json));
            console.log(`[DocumentIndex] Saved index to ${this.indexPath}.`);
        } catch (e: any) {
            console.error(`[DocumentIndex] Failed to save index:`, e.message);
        }
    }

    /**
     * Adds a single document or chunk to the index.
     */
    public add(document: any) {
        if (!document.id) {
            throw new Error('Document must have an ID field');
        }
        if (this.miniSearch.has(document.id)) {
            this.miniSearch.remove(document); // Remove old version if updating
        }
        this.miniSearch.add(document);
    }

    /**
     * Checks if a document ID exists in the index.
     */
    public has(id: string): boolean {
        return this.miniSearch.has(id);
    }

    /**
     * Adds multiple documents to the index.
     */
    public addAll(documents: any[]) {
        this.miniSearch.removeAll(documents.filter(d => this.miniSearch.has(d.id)));
        this.miniSearch.addAll(documents);
    }

    /**
     * Removes documents matching a property condition (e.g. all pages for a specific filename)
     */
    public removeByProperty(property: string, value: any) {
        const toRemove = [];
        // MiniSearch lacks a direct query-by-field that returns full docs efficiently without search, 
        // but we can iterate active docs if we store them or index appropriately.
        // As a workaround, we can rebuild the index excluding the matches, or just execute a search.
        // Assuming we store `filename` or `path` in storeFields:

        // @ts-ignore - internal access to stored fields
        const storedDocs = this.miniSearch._storedFields;
        const idField = this.options.idField ?? 'id';
        for (const [, doc] of storedDocs.entries()) {
            // NOTE: `_storedFields` is keyed by MiniSearch's internal numeric short id,
            // not the document id. Pass the full stored doc (which includes the real
            // `idField`) so `removeAll` can resolve and remove the correct documents.
            if (doc && doc[property] === value) {
                const id = doc[idField];
                if (this.miniSearch.has(id)) {
                    toRemove.push(doc);
                }
            }
        }

        if (toRemove.length > 0) {
            try {
                this.miniSearch.removeAll(toRemove);
            } catch (e: any) {
                console.error(`[DocumentIndex] Error removing docs matching ${property} === ${value}:`, e?.message || e);
            }
            console.log(`[DocumentIndex] Removed ${toRemove.length} indexed chunks matching ${property} === ${value}`);
        }
    }

    /**
     * Perform a search query against the index.
     */
    public search(query: string, options?: any) {
        return this.miniSearch.search(query, options);
    }

    public get count() {
        return this.miniSearch.documentCount;
    }
}
