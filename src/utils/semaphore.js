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

	// priority waiters jump ahead of normal ones (FIFO among themselves), are still
	// bound by the concurrency limit, and are never rejected for queue length.
	acquire({ priority = false } = {}) {
		if (this.active < this.limit) {
			this.active++;
			return Promise.resolve();
		}
		if (!priority && this.queue.length >= this.maxQueue)
			return Promise.reject(new QueueFullError());
		return new Promise((resolve) => {
			const waiter = { resolve, priority };
			if (!priority) return this.queue.push(waiter);
			let i = 0;
			while (i < this.queue.length && this.queue[i].priority) i++;
			this.queue.splice(i, 0, waiter);
		});
	}

	release() {
		const next = this.queue.shift();
		if (next) next.resolve(); // slot handed straight to the next waiter
		else this.active--;
	}

	async run(fn, opts) {
		await this.acquire(opts);
		try {
			return await fn();
		} finally {
			this.release();
		}
	}
}

module.exports = { Semaphore, QueueFullError };
