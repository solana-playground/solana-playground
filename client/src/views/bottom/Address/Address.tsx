import styled from "styled-components";

import Menu from "../../../components/Menu";
import Tooltip from "../../../components/Tooltip";
import { Copy, External } from "../../../components/Icons";
import { useBlockExplorer, useCopy, useWallet } from "../../../hooks";

export const Address = () => {
  const blockExplorer = useBlockExplorer();
  const wallet = useWallet();
  const walletPkStr = wallet ? wallet.publicKey.toBase58() : "";
  const [copied, copyAddress] = useCopy(walletPkStr);
  if (!wallet) return null;

  return (
    <Menu.Context
      items={[
        {
          name: "Copy address",
          onClick: copyAddress,
          color: copied ? "success" : undefined,
          icon: <Copy />,
        },
        {
          name: `View in block explorer (${blockExplorer.name})`,
          onClick: () => {
            window.open(
              blockExplorer.getAddressUrl(walletPkStr),
              "_blank",
              "noopener noreferrer"
            );
          },
          icon: <External />,
        },
      ]}
    >
      <Tooltip element="Your address">
        <AddressText>{walletPkStr}</AddressText>
      </Tooltip>
    </Menu.Context>
  );
};

const AddressText = styled.span``;
