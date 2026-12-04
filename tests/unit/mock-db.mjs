const noopModel = new Proxy(
  {},
  {
    get() {
      return async () => null;
    },
  }
);

export const db = new Proxy(
  {},
  {
    get(_target, prop) {
      if (prop === "$queryRaw" || prop === "$executeRawUnsafe") {
        return async () => [];
      }
      return noopModel;
    },
  }
);
