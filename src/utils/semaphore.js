// Tiny counting semaphore with a bounded wait queue.
class QueueFullError extends Error {
	constructor() {
		super("semaphore queue full");
		this.code = "QUEUE_FULL";
	}
}

class Semaphore {
	constructor(limit, maxQueue = Infinity) {
		this.limit = limit;
		this.maxQueue = maxQueue;
		this.active = 0;
		this.queue = [];
	}

	acquire() {
		if (this.active < this.limit) {
			this.active++;
			return Promise.resolve();
		}
		if (this.queue.length >= this.maxQueue) return Promise.reject(new QueueFullError());
		return new Promise((resolve) => this.queue.push(resolve));
	}

	release() {
		const next = this.queue.shift();
		if (next) next(); // slot handed straight to the next waiter
		else this.active--;
	}

	async run(fn) {
		await this.acquire();
		try {
			return await fn();
		} finally {
			this.release();
		}
	}
}

module.exports = { Semaphore, QueueFullError };
