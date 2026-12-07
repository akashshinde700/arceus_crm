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
      // tests can stub the signed-in member: globalThis.__mockMember = { role, active }
      if (prop === "teamMember") {
        return new Proxy(
          {},
          { get: (_t, m) => (m === "findUnique" ? async () => globalThis.__mockMember ?? null : async () => null) }
        );
      }
      // tests can stub a whole model: globalThis.__mockModel.followUp = { findMany: async () => [...] }
      const stubs = globalThis.__mockModel;
      if (stubs && stubs[prop]) return stubs[prop];
      return noopModel;
    },
  }
);
