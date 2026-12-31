import { useEffect, useMemo, useRef, useState } from "react";
import styled, { css } from "styled-components";

import Img from "../../../../../components/Img";
import Text, { TextProps } from "../../../../../components/Text";
import Select, { findSelectOption } from "../../../../../components/Select";
import { Spinner } from "../../../../../components/Loading";
import { Checkmark, Info, Sad } from "../../../../../components/Icons";
import { useAsyncEffect } from "../../../../../hooks";
import {
  PgCommon,
  PgExplorer,
  PgFramework,
  PgTemplate,
} from "../../../../../utils";

// TODO: Share with `CreateWorkspace`
const Tooling = () => {
  const [state, setState] = useState<{
    frameworkName: FrameworkName;
    version: string;
  }>();
  const [statusTextProps, setStatusTextProps] = useState<TextProps>();

  // Get the initial framework name and version
  useEffect(() => {
    const data = PgCommon.tryCall(() => {
      return PgTemplate.getMetadataFromFiles(PgExplorer.getAllFiles());
    });
    const versionedTemplate = data
      ? TEMPLATES.find((t) => t === `${data.name}-${data.version}`)
      : null;
    if (!versionedTemplate) {
      setStatusTextProps({
        children: "This template does not support version selection",
        kind: "info",
        icon: <Info />,
      });
      return;
    }

    try {
      const { name, version } = data!;
      const framework = PgFramework.all.find(
        (f) => f.name.toLowerCase() === name
      );
      if (!framework) {
        throw new Error(`Failed to find the current framework: ${name}`);
      }
      if (!framework.versions.includes(version)) {
        throw new Error(`Unsupported framework version: ${version}`);
      }

      setState({ frameworkName: framework.name, version });
      return;
    } catch (e: any) {
      setStatusTextProps({
        children: e?.message ? e.message : "Failed to get toolchain",
        kind: "error",
        icon: <Sad />,
      });
    }
  }, []);

  const frameworkOpts = useMemo(() => {
    return PgFramework.all
      .filter((f) => {
        const hasOnlyLegacyVersion =
          f.versions.length === 1 && f.versions[0] === f.legacy?.version;
        return !hasOnlyLegacyVersion;
      })
      .map((f) => ({
        label: (
          <Framework>
            <FrameworkImage src={f.icon} alt={f.name} $circle={f.circleImage} />
            <FrameworkName>{f.name}</FrameworkName>
          </Framework>
        ),
        value: f.name,
      }));
  }, []);

  const frameworkOpt = useMemo(
    () => findSelectOption(frameworkOpts, state?.frameworkName),
    [frameworkOpts, state?.frameworkName]
  );

  const versionOpts = useMemo(() => {
    if (!state?.frameworkName) return [];
    return getSortedVersions(state.frameworkName).map((ver, i) => ({
      label: i ? ver : `${ver} (latest)`,
      value: ver,
    }));
  }, [state?.frameworkName]);

  const versionOpt = useMemo(
    () => findSelectOption(versionOpts, state?.version),
    [versionOpts, state?.version]
  );

  // Update framework and version
  const initialized = useRef(false);
  useAsyncEffect(async () => {
    if (!state) return;

    // Skip update on the initial mount
    if (!initialized.current) {
      initialized.current = true;
      return;
    }

    try {
      setStatusTextProps({
        children: "Updating...",
        kind: "info",
        icon: <Spinner />,
      });

      await PgCommon.transition(async () => {
        const framework = PgFramework.get(state.frameworkName);
        const templateFiles = await framework.getTemplateFiles(state.version);
        const { convertToPlayground } = await framework.import();
        const pgFiles = await convertToPlayground(templateFiles);
        const manifest = pgFiles.find(([path]) => path === "Cargo.toml");
        if (!manifest) throw new Error("`Cargo.toml` not found");

        await PgExplorer.saveItem(...manifest);
      });

      setStatusTextProps({
        children: "Successfully updated.",
        kind: "success",
        icon: <Checkmark />,
      });
    } catch (e: any) {
      console.log("Update failed:", e);
      setStatusTextProps({
        children: "Update failed.",
        kind: "error",
        icon: <Sad />,
      });
    }
  }, [state]);

  if (!state) {
    if (statusTextProps) {
      return (
        <Wrapper>
          <Row>{statusTextProps && <Text {...statusTextProps} />}</Row>
        </Wrapper>
      );
    }

    return null;
  }

  return (
    <Wrapper>
      <Row>
        <SelectLabel>Framework</SelectLabel>
        <Select
          options={frameworkOpts}
          value={frameworkOpt}
          onChange={(opt) => {
            const frameworkName = opt.value;
            setState((s) => {
              if (s && s.frameworkName === frameworkName) return s;
              return {
                frameworkName,
                version: getSortedVersions(frameworkName)[0],
              };
            });
          }}
        />
      </Row>

      <Row>
        <SelectLabel>Version</SelectLabel>
        <Select
          options={versionOpts}
          value={versionOpt}
          onChange={(opt) => {
            const version = opt.value;
            setState((s) => {
              if (s && s.version === version) return s;
              return { ...s!, version };
            });
          }}
        />
      </Row>

      {statusTextProps && (
        <Row>
          <Text {...statusTextProps} />
        </Row>
      )}
    </Wrapper>
  );
};

/**
 * Get the available framework versions (sorted from newest to oldest; based on
 * SemVer, not release date).
 *
 * @param frameworkName framework name
 * @returns the sorted versions
 */
const getSortedVersions = (frameworkName: FrameworkName) => {
  const framework = PgFramework.get(frameworkName);
  return (
    framework.versions
      // Exclude the legacy version.
      //
      // Important: `filter` creates a new array, which is needed because `sort`
      // modifies the array in-place.
      .filter((v) => v !== framework.legacy?.version)
      // Newest -> Oldest (SemVer)
      .sort((a, b) => PgCommon.compareVersion(b, a))
  );
};

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
`;

const Row = styled.div`
  &:last-child {
    margin-top: 0.5rem;
  }
`;

const SelectLabel = styled.div`
  margin-bottom: 0.25rem;
`;

const Framework = styled.div`
  display: flex;
  gap: 0.5rem;
`;

const FrameworkImage = styled(Img)<{ $circle?: boolean }>`
  ${({ $circle }) => css`
    width: 1rem;
    height: 1rem;
    border-radius: ${$circle && "50%"};
  `}
`;

const FrameworkName = styled.span``;

export default Tooling;
