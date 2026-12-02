import { FC, ReactNode, useEffect, useState } from "react";
import styled, { css } from "styled-components";

import Foldable from "../../../../../components/Foldable";
import Binary from "./Binary";
import BuildFlags from "./BuildFlags";
import Idl from "./Idl";
import ProgramId from "./ProgramId";
import Tooling from "./Tooling";
import { PgFramework, PgSettings } from "../../../../../utils";
import { useExplorer, useRenderOnChange } from "../../../../../hooks";

/** All project settings */
const DEFAULT_PROJECT_SETTINGS: ProjectSettingProps[] = [
  {
    title: "Program ID",
    description: "Program address or keypair",
    element: <ProgramId />,
    isOpen: true,
  },
  {
    title: "Binary",
    description: "Program binary",
    element: <Binary />,
  },
  {
    title: "IDL",
    description: "Program IDL (deployment uses PMP)",
    element: <Idl />,
  },
];

const ProjectSettings = () => {
  const experimentalUnstable = useRenderOnChange(
    PgSettings.onDidChangeExperimentalUnstable
  );

  const [settings, setSettings] = useState<ProjectSettingProps[]>();

  const explorer = useExplorer();

  useEffect(() => {
    const settings = [...DEFAULT_PROJECT_SETTINGS];
    if (PgSettings.experimental.unstable) {
      settings.splice(1, 0, {
        title: "Tooling",
        description: "Program build toolchain",
        element: <Tooling />,
      });
    }

    const framework = PgFramework.getFromFiles();
    switch (framework?.name) {
      case "Anchor":
      case "Seahorse": {
        // TODO: Remove or allow specifying build arguments?
        if (
          process.env.NODE_ENV !== "production" &&
          !PgSettings.experimental.unstable
        ) {
          settings.push({
            title: "Build flags",
            description: "Anchor build flags",
            element: <BuildFlags />,
          });
        }

        break;
      }
    }

    setSettings(settings);
  }, []);

  if (!settings || !explorer.allWorkspaceNames?.length) return null;

  return (
    <Wrapper>
      {settings
        .filter((s) => s.title !== "Template" || experimentalUnstable)
        .map((setting) => (
          <ProjectSetting key={setting.title} {...setting} />
        ))}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  justify-content: center;
  margin-top: 1rem;
  border-top: 1px solid ${({ theme }) => theme.colors.default.border};
`;

interface ProjectSettingProps {
  /** Title text that will be shown as a foldable title */
  title: string;
  /** Description of the setting that will be shown after unfolding */
  description: string;
  /** Component that will be shown inside the foldable and under the description */
  element: ReactNode;
  /** Whether the foldable is open by default */
  isOpen?: boolean;
}

const ProjectSetting: FC<ProjectSettingProps> = ({
  title,
  description,
  element,
  isOpen,
}) => (
  <ProjectSettingWrapper>
    <Foldable isOpen={isOpen} element={title}>
      <ProjectSettingsInside>
        <ProjectSettingDescription>{description}</ProjectSettingDescription>
        <ProjectSettingContent>{element}</ProjectSettingContent>
      </ProjectSettingsInside>
    </Foldable>
  </ProjectSettingWrapper>
);

const ProjectSettingWrapper = styled.div`
  margin-top: 1rem;
`;

const ProjectSettingsInside = styled.div`
  padding: 0 0.5rem;
`;

const ProjectSettingDescription = styled.div`
  ${({ theme }) => css`
    color: ${theme.colors.default.textSecondary};
    font-size: ${theme.font.code.size.small};
  `}
`;

const ProjectSettingContent = styled.div`
  margin-top: 0.5rem;
`;

export default ProjectSettings;
