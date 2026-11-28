import { useEffect, useMemo, useRef, useState } from "react";
import styled from "styled-components";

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
  const [frameworkName, setFrameworkName] = useState<FrameworkName>();
  const [version, setVersion] = useState<string>();
  const [statusTextProps, setStatusTextProps] = useState<TextProps>();

  // Get the initial framework name and version
  useEffect(() => {
    const data = PgCommon.tryCall(() => {
      return PgTemplate.getMetadataFromFiles(PgExplorer.getAllFiles());
    });
    if (!data) {
      setStatusTextProps({
        children: "This template does not support version selection.",
        kind: "info",
        icon: <Info />,
      });
      return;
    }

    try {
      const { name, version } = data;
      const versionedTemplate = TEMPLATES.find(
        (t) => t === `${name}-${version}`
      );
      if (versionedTemplate) {
        const framework = PgFramework.all.find(
          (f) => f.name.toLowerCase() === name
        );
        if (!framework) {
          throw new Error(`Failed to find the current framework: ${name}`);
        }
        if (!framework.versions.includes(version)) {
          throw new Error(`Unsupported framework version: ${version}`);
        }

        setFrameworkName(framework.name);
        setVersion(version);

        return;
      }
    } catch (e: any) {
      setStatusTextProps({
        children: e?.message ? e.message : "Failed to get toolchain",
        kind: "error",
        icon: <Sad />,
      });
    }
  }, []);

  const frameworks = useMemo(() => PgFramework.all.filter((f) => f.legacy), []);

  const frameworkOpts = useMemo(
    () => frameworks.map((f) => ({ label: f.name, value: f.name })),
    [frameworks]
  );

  const frameworkOpt = useMemo(
    () => findSelectOption(frameworkOpts, frameworkName),
    [frameworkOpts, frameworkName]
  );

  // Sync `frameworkName` and `frameworkOpt`
  useEffect(() => {
    if (frameworkName) {
      setFrameworkName(frameworkOpt?.value ? frameworkOpt.value : null);
    }
  }, [frameworkName, frameworkOpt]);

  const versionOpts = useMemo(() => {
    if (!frameworkName) return [];
    return [...PgFramework.get(frameworkName).versions]
      .sort((a, b) => PgCommon.compareVersion(b, a))
      .map((ver, i) => ({ label: i ? ver : `${ver} (latest)`, value: ver }));
  }, [frameworkName]);

  const versionOpt = useMemo(
    () => findSelectOption(versionOpts, version),
    [versionOpts, version]
  );

  // Sync `version` and `versionOpt`
  useEffect(() => {
    if (version) setVersion(versionOpt?.value ? versionOpt.value : null);
  }, [version, versionOpt]);

  // Update framework and version
  const initialized = useRef(false);
  useAsyncEffect(async () => {
    if (!frameworkName || !version) return;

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
        const framework = PgFramework.get(frameworkName);
        const templateFiles = await framework.getTemplateFiles(version);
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
  }, [frameworkName, version]);

  if (!frameworkName) {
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
          onChange={(opt) => setFrameworkName(opt.value)}
        />
      </Row>

      <Row>
        <SelectLabel>Version</SelectLabel>
        <Select
          options={versionOpts}
          value={versionOpt}
          onChange={(opt) => setVersion(opt.value)}
        />
      </Row>

      <Row>{statusTextProps && <Text {...statusTextProps} />}</Row>
    </Wrapper>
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

export default Tooling;
