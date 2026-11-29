// Publication endpoints are sent to the browser as URLs, not server actions,
// so conflicts and other failures retain their HTTP status.
export const publishCategory = '/api/publication/category/publish';
export const publishProduct = '/api/publication/product/publish';
export const publishStore = '/api/publication/store/publish';
export const publishLandingItem = '/api/publication/landing/publish';
export const unpublishCategory = '/api/publication/category/unpublish';
export const unpublishProduct = '/api/publication/product/unpublish';
export const unpublishStore = '/api/publication/store/unpublish';
export const unpublishLandingItem = '/api/publication/landing/unpublish';
export const deleteCategory = '/api/publication/category/delete';
export const deleteProduct = '/api/publication/product/delete';
export const deleteLandingItem = '/api/publication/landing/delete';
