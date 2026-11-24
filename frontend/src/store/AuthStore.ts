import { create } from "zustand";
import { type User } from "@server/schemas/users";
import { client, setSessionExpiredHandler } from "../lib/api/client";

export type SafeUser = Omit<User, "password">;

type AuthResponse = { result?: { user: SafeUser | null } };

const useAuthStore = create<{
  user: SafeUser | null;
  authLoading: boolean;
  tokenLoading: boolean;
  setUser: (args: SafeUser) => void;
  logoutService: () => void;
  loginService: (email: string, password: string) => void;
  loginWithToken: () => Promise<void>;
}>((set) => ({
  user: null,
  authLoading: false,
  tokenLoading: true,
  setUser: (args) => set({ user: args }),
  logoutService: () => {
    set({ user: null, authLoading: false, tokenLoading: false });
    client.api.v0.user.logout.$post().catch(() => {});
  },
  loginService: async (email, password) => {
    set({ authLoading: true });
    try {
      const res = await client.api.v0.user.login.$post({
        json: { email, password },
      });
      const data = res.ok
        ? ((await res.json()) as unknown as AuthResponse)
        : null;
      set({ user: data?.result?.user ?? null, authLoading: false });
    } catch (err) {
      console.log(err);
      set({ authLoading: false });
    }
  },
  loginWithToken: async () => {
    try {
      const res = await client.api.v0.user.me.$get();
      const data = res.ok
        ? ((await res.json()) as unknown as AuthResponse)
        : null;
      set({ user: data?.result?.user ?? null, tokenLoading: false });
    } catch (err) {
      console.log(err);
      set({ user: null, tokenLoading: false });
    }
  },
}));

setSessionExpiredHandler(() =>
  useAuthStore.setState({
    user: null,
    authLoading: false,
    tokenLoading: false,
  }),
);

export default useAuthStore;
