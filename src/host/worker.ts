import { runHostIn, type WorkerScope } from './link';

runHostIn(self as unknown as WorkerScope);
