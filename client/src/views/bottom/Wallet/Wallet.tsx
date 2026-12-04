import styled, { css } from "styled-components";

import Button from "../../../components/Button";
import Menu from "../../../components/Menu";
import Tooltip from "../../../components/Tooltip";
import { useRenderOnChange, useWallet } from "../../../hooks";
import { PgCommand, PgWallet } from "../../../utils";

export const Wallet = () => {
  const show = useRenderOnChange(PgWallet.onDidChangeShow);

  const wallet = useWallet();
  const isConnected = !!wallet;

  return (
    <Menu.Context
      items={[
        {
          name: `${show ? "Hide" : "Show"} wallet pop-up`,
          onClick: () => (PgWallet.show = !PgWallet.show),
          showCondition: isConnected,
        },
      ]}
    >
      <Tooltip element="Toggle Playground Wallet">
        <ConnectButton
          onClick={() => PgCommand.connect.execute()}
          kind="transparent"
          leftIcon={<WalletStatus isConnected={isConnected} />}
        >
          {wallet
            ? wallet.isPg
              ? "Connected to Playground Wallet"
              : `Connected to ${wallet.name}`
            : "Not connected"}
        </ConnectButton>
      </Tooltip>
    </Menu.Context>
  );
};

const ConnectButton = styled(Button)`
  ${({ theme }) => css`
    height: 100%;
    padding: 0 0.75rem;
    margin-right: -0.5rem;
    border: none;

    &:hover {
      background: ${theme.views.bottom.color + theme.default.transparency.low};
    }
  `}
`;

const WalletStatus = styled.span<{ isConnected: boolean }>`
  ${({ isConnected, theme }) => css`
    &::before {
      content: "";
      display: block;
      width: 0.75rem;
      height: 0.75rem;
      border-radius: 50%;
      margin-right: 0.25rem;
      background: ${isConnected
        ? theme.colors.state.success.color
        : theme.colors.state.error.color};
    }
  `}
`;
