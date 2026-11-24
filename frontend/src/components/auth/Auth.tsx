import { useEffect, type ReactNode } from "react";
import useAuthStore from "../../store/AuthStore";

export default function Auth({ children }: { children: ReactNode }) {
  const loginWithToken = useAuthStore((s) => s.loginWithToken);
  const tokenLoading = useAuthStore((s) => s.tokenLoading);

  useEffect(() => {
    localStorage.removeItem("jwt_access_token"); // legacy cleanup, safe to delete later
    loginWithToken();
  }, [loginWithToken]);

  return <div>{tokenLoading ? "" : children}</div>;
}
