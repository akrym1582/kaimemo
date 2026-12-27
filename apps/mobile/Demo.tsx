import { SafeAreaProvider } from "react-native-safe-area-context";
import { Ledger } from "./Ledger";
import { mode } from "./mode";
export default function Demo() {
  if (mode !== "demo" && mode !== "offline") throw Error("Invalid package");
  return (
    <SafeAreaProvider>
      <Ledger name="kaimemo" family={null} start={false} close={() => {}} />
    </SafeAreaProvider>
  );
}
