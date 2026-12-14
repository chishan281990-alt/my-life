import {initialState, validateState} from './model.js';

const name = 'my-life:' + new URL('./', import.meta.url).pathname;
const collection = 'documents';

export function openStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(collection).add(initialState(), 'state');
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('请关闭其他 My life 页面，再重新打开。'));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

export function changeState(db, mutation) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(collection, mutation ? 'readwrite' : 'readonly');
    const store = tx.objectStore(collection);
    const read = store.get('state');
    let result;
    let failure;
    read.onsuccess = () => {
      try {
        result = read.result;
        if (!result) throw new Error('本机数据缺失。');
        if (mutation) {
          result = validateState(mutation(result) ?? result);
          store.put(result, 'state');
        }
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure || tx.error || new Error('本机保存失败。'));
  });
}
