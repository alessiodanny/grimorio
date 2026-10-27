/** LRU a capacità fissa: `Map` mantiene l'ordine di inserimento, quindi la prima chiave è la meno recente. */
export class LruCache<V> {
	private readonly entries = new Map<string, V>();

	private readonly capacity: number;

	// niente parameter property: il modulo gira anche con il type stripping di Node (deploy/measure-p95.ts)
	constructor(capacity: number) {
		this.capacity = capacity;
	}

	get size(): number {
		return this.entries.size;
	}

	get(key: string): V | undefined {
		const value = this.entries.get(key);
		if (value === undefined) return undefined;
		this.entries.delete(key);
		this.entries.set(key, value);
		return value;
	}

	set(key: string, value: V): void {
		this.entries.delete(key);
		this.entries.set(key, value);
		if (this.entries.size > this.capacity) {
			const oldest = this.entries.keys().next();
			if (!oldest.done) this.entries.delete(oldest.value);
		}
	}

	clear(): void {
		this.entries.clear();
	}
}
