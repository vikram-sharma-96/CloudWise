import { cloudStore, handle } from '../lib/http.js';

export default { fetch: request => handle(request, cloudStore()) };
