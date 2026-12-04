// A tiny in-process EVM for the tests: deploy, send, call, read logs.
import { readFileSync } from "node:fs";
import { Common, Chain, Hardfork } from "@ethereumjs/common";
import { LegacyTransaction } from "@ethereumjs/tx";
import { Account, Address, hexToBytes, bytesToHex } from "@ethereumjs/util";
import { VM } from "@ethereumjs/vm";
import { encodeFunctionData, decodeFunctionResult, decodeErrorResult, decodeEventLog, encodeDeployData } from "viem";
import { privateKeyToAccount } from "viem/accounts";

export const artifact = JSON.parse(readFileSync(new URL("../out/UndercardRacks.json", import.meta.url), "utf8"));
const { abi } = artifact;

export function key(n) {
  const pk = `0x${n.toString(16).padStart(64, "0")}`;
  return { pk, address: privateKeyToAccount(pk).address };
}

export async function chain(...wallets) {
  const common = new Common({ chain: Chain.Mainnet, hardfork: Hardfork.Paris });
  const vm = await VM.create({ common });
  for (const w of wallets) {
    await vm.stateManager.putAccount(Address.fromString(w.address), Account.fromAccountData({ balance: 10n ** 21n }));
  }

  async function send(from, to, data) {
    const acct = await vm.stateManager.getAccount(Address.fromString(from.address));
    const tx = LegacyTransaction.fromTxData(
      { nonce: acct.nonce, gasPrice: 10n, gasLimit: 5_000_000n, to: to ? Address.fromString(to) : undefined, data: hexToBytes(data) },
      { common },
    ).sign(hexToBytes(from.pk));
    const res = await vm.runTx({ tx, skipBlockGasLimitValidation: true, skipHardForkValidation: true });
    const err = res.execResult.exceptionError;
    if (err) {
      const ret = bytesToHex(res.execResult.returnValue);
      let reason = err.error;
      try {
        const d = decodeErrorResult({ abi, data: ret });
        reason = d.errorName;
      } catch {}
      return { ok: false, reason, logs: [] };
    }
    const logs = res.receipt.logs.map(([, topics, data]) => {
      try {
        return decodeEventLog({ abi, topics: topics.map(bytesToHex), data: bytesToHex(data) });
      } catch {
        return null;
      }
    }).filter(Boolean);
    return { ok: true, created: res.createdAddress?.toString(), logs, gas: res.totalGasSpent };
  }

  return {
    async deploy(from, args) {
      const r = await send(from, null, encodeDeployData({ abi, bytecode: artifact.bytecode, args }));
      if (!r.ok) throw new Error(`deploy failed: ${r.reason}`);
      return r.created;
    },
    tx(from, contract, functionName, args = []) {
      return send(from, contract, encodeFunctionData({ abi, functionName, args }));
    },
    async read(contract, functionName, args = []) {
      const res = await vm.evm.runCall({
        to: Address.fromString(contract),
        data: hexToBytes(encodeFunctionData({ abi, functionName, args })),
        gasLimit: 5_000_000n,
      });
      if (res.execResult.exceptionError) {
        let reason = res.execResult.exceptionError.error;
        try {
          reason = decodeErrorResult({ abi, data: bytesToHex(res.execResult.returnValue) }).errorName;
        } catch {}
        throw new Error(reason);
      }
      return decodeFunctionResult({ abi, functionName, data: bytesToHex(res.execResult.returnValue) });
    },
  };
}
