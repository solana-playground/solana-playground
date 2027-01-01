import {
  ComponentPropsWithoutRef,
  CSSProperties,
  FC,
  forwardRef,
  MouseEvent,
  ReactNode,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";
import styled, { css, useTheme } from "styled-components";

import ExplorerButtons from "./ExplorerButtons";
import Button, { ButtonProps } from "../../../../components/Button";
import Dnd, { DragStartEvent, DragEndEvent } from "../../../../components/Dnd";
import LangIcon from "../../../../components/LangIcon";
import { ExplorerContextMenu } from "./ExplorerContextMenu";
import { ReplaceItem } from "./Modals";
import {
  Plus,
  Rocket,
  ShortArrow,
  TestTube,
  Triangle,
  Wrench,
} from "../../../../components/Icons";
import { PgCommon, PgExplorer, PgView } from "../../../../utils";
import { useCreateItem } from "./useCreateItem";
import { useExplorerContextMenu } from "./useExplorerContextMenu";
import { useHandleItemState } from "./useHandleItemState";
import { useKeybind, useOnClickOutside } from "../../../../hooks";

const Folders = () => {
  useHandleItemState();

  const ctxMenu = useExplorerContextMenu();
  const { createItem } = useCreateItem();

  useKeybind(
    [
      { keybind: "Alt+N", handle: createItem },
      { keybind: "F2", handle: ctxMenu.renameItem },
      { keybind: "Delete", handle: ctxMenu.deleteItem },
    ],
    []
  );

  const wrapperRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const fillerRef = useRef<HTMLDivElement>(null);

  // Reset selected on clicks outside the file section but still inside the page
  useOnClickOutside(rootRef, (target) => {
    if (target.contains(fillerRef.current)) PgExplorer.resetSelectedEl();
  });

  // Reset ctx selected on clicks anywhere outside the file section
  useOnClickOutside(rootRef, PgExplorer.resetCtxSelectedEl);

  const overStyle = useDndOverStyle();

  // No need to memoize here
  const projectRootPath = PgExplorer.getProjectRootPath();
  const projectRootFolder = PgExplorer.getFolderContent(projectRootPath);
  if (!projectRootFolder) return null;

  const { files, folders } = projectRootFolder;
  const [programFiles, withoutProgramFiles] = PgCommon.filterWithRemaining(
    files,
    (f) => f === "Cargo.toml"
  );
  const [clientFiles, otherFiles] = PgCommon.filterWithRemaining(
    withoutProgramFiles,
    // TODO: Avoid hardcoding file names
    (f) =>
      f === "package.json" || f === "package-lock.json" || f === "yarn.lock"
  );

  const [programFolders, withoutProgramFolders] = PgCommon.filterWithRemaining(
    folders,
    (f) => f === PgExplorer.PATHS.SRC_DIRNAME
  );
  const [clientFolders, otherFolders] = PgCommon.filterWithRemaining(
    withoutProgramFolders,
    (f) =>
      f === PgExplorer.PATHS.CLIENT_DIRNAME ||
      f === PgExplorer.PATHS.TESTS_DIRNAME
  );

  return (
    <>
      <ExplorerButtons />

      <ExplorerDndContext>
        <ExplorerContextMenu {...ctxMenu}>
          <Dnd.Droppable id={projectRootPath} overStyle={overStyle}>
            <Wrapper ref={wrapperRef}>
              <RootWrapper
                ref={rootRef}
                id={PgView.ids.ROOT_DIR}
                data-path={projectRootPath}
              >
                {/* Program */}
                <SectionTopWrapper>
                  <SectionHeader>Program</SectionHeader>
                  {folders.includes(PgExplorer.PATHS.SRC_DIRNAME) ? (
                    <>
                      <SectionButton
                        onClick={ctxMenu.runBuild}
                        disabled={ctxMenu.buildLoading}
                        icon={<Wrench />}
                        addTextMargin
                      >
                        Build
                      </SectionButton>
                      <SectionButton
                        onClick={ctxMenu.runDeploy}
                        disabled={ctxMenu.deployState !== "ready"}
                        icon={<Rocket />}
                        addTextMargin
                      >
                        Deploy
                      </SectionButton>
                    </>
                  ) : (
                    <SectionButton onClick={ctxMenu.addProgram} icon={<Plus />}>
                      Add
                    </SectionButton>
                  )}
                </SectionTopWrapper>
                <ItemGroup
                  items={{ files: programFiles, folders: programFolders }}
                  projectRootPath={projectRootPath}
                />

                {/* Client and tests */}
                <SectionTopWrapper>
                  <SectionHeader>Client</SectionHeader>
                  {folders.includes(PgExplorer.PATHS.CLIENT_DIRNAME) ? (
                    <SectionButton
                      onClick={ctxMenu.runClientFolder}
                      icon={<Triangle rotate="90deg" />}
                      title="Run All (in client dir)"
                      addTextMargin
                    >
                      Run
                    </SectionButton>
                  ) : (
                    <SectionButton onClick={ctxMenu.addClient} icon={<Plus />}>
                      Add client
                    </SectionButton>
                  )}

                  {folders.includes(PgExplorer.PATHS.TESTS_DIRNAME) ? (
                    <SectionButton
                      onClick={ctxMenu.runTestFolder}
                      icon={<TestTube />}
                      title="Test All (in tests dir)"
                    >
                      Test
                    </SectionButton>
                  ) : (
                    <SectionButton onClick={ctxMenu.addTests} icon={<Plus />}>
                      Add tests
                    </SectionButton>
                  )}
                </SectionTopWrapper>
                <ItemGroup
                  items={{ files: clientFiles, folders: clientFolders }}
                  projectRootPath={projectRootPath}
                />

                {/* Other */}
                {(otherFiles.length > 0 || otherFolders.length > 0) && (
                  <SectionTopWrapper>
                    <SectionHeader>Other</SectionHeader>
                  </SectionTopWrapper>
                )}
                <ItemGroup
                  items={{ files: otherFiles, folders: otherFolders }}
                  projectRootPath={projectRootPath}
                />
              </RootWrapper>

              <Filler ref={fillerRef} />
            </Wrapper>
          </Dnd.Droppable>
        </ExplorerContextMenu>
      </ExplorerDndContext>
    </>
  );
};

const ExplorerDndContext: FC = ({ children }) => {
  const [activeItemProps, setActiveItemProps] = useState<any>(null);
  const [parentFolderEl, setParentFolderEl] = useState<HTMLElement | null>(
    null
  );

  const handleDragStart = useCallback((ev: DragStartEvent) => {
    const props: any = ev.active.data.current;
    const el = PgExplorer.getElFromPath(props.path);
    if (!el) return;

    // Get the class name from the element to persist the folder open state
    setActiveItemProps({ ...props, className: el.className });
    setParentFolderEl(el.parentElement!);
  }, []);

  const handleDragEnd = useCallback(async (ev: DragEndEvent) => {
    const { active, over } = ev;
    if (!over) return;

    const fromPath = active.id as string;
    const toPath = over.id as string;
    if (PgCommon.isPathsEqual(fromPath, toPath)) return;

    // Destination should be a folder
    const isToPathFolder = PgExplorer.getItemTypeFromPath(toPath).folder;
    if (!isToPathFolder) return;

    // Should not be able to move parent dir into child
    const isFromPathFolder = PgExplorer.getItemTypeFromPath(fromPath).folder;
    if (isFromPathFolder && toPath.startsWith(fromPath)) return;

    const itemName = PgExplorer.getItemNameFromPath(fromPath);
    const newPath = PgExplorer.toCanonicalPath(
      PgCommon.joinPaths(toPath, itemName)
    );
    if (PgCommon.isPathsEqual(fromPath, newPath)) return;

    try {
      await PgExplorer.renameItem(fromPath, newPath, {
        skipNameValidation: true,
      });
    } catch (e: any) {
      if (e.message === PgExplorer.errors.ALREADY_EXISTS) {
        await PgView.setModal(
          <ReplaceItem fromPath={fromPath} toPath={newPath} />
        );
      }
    }
  }, []);

  const Item = activeItemProps
    ? PgExplorer.getItemTypeFromPath(activeItemProps.path).file
      ? StyledFile
      : StyledFolder
    : null;

  return (
    <Dnd.Context
      dragOverlay={{
        Element: Item && <Item {...activeItemProps} />,
        portalContainer: parentFolderEl,
        dropAnimation: null,
      }}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      {children}
    </Dnd.Context>
  );
};

interface SectionButtonProps extends ButtonProps {
  icon: ReactNode;
  addTextMargin?: boolean;
}

const SectionButton: FC<SectionButtonProps> = ({
  onClick,
  icon,
  addTextMargin,
  children,
  ...props
}) => (
  <Button onClick={onClick} kind="icon" {...props}>
    {icon}
    <SectionButtonText addTextMargin={addTextMargin}>
      {children}
    </SectionButtonText>
  </Button>
);

const SectionButtonText = styled.span<
  Pick<SectionButtonProps, "addTextMargin">
>`
  ${({ addTextMargin }) => css`
    margin: 0 0.25rem;
    ${addTextMargin && "margin-left: 0.50rem"};
  `}
`;

interface FolderGroupProps {
  items: NonNullable<ReturnType<typeof PgExplorer["getFolderContent"]>>;
  projectRootPath: string;
}

const ItemGroup: FC<FolderGroupProps> = ({ items, projectRootPath }) => (
  <>
    {items.folders
      .sort((a, b) => a.localeCompare(b))
      .map((folderName) => (
        <RecursiveFolder
          key={folderName}
          path={PgCommon.appendSlash(
            PgCommon.joinPaths(projectRootPath, folderName)
          )}
        />
      ))}

    {items.files
      .sort((a, b) => a.localeCompare(b))
      .map((fileName) => (
        <Dnd.Draggable
          key={fileName}
          id={PgCommon.joinPaths(projectRootPath, fileName)}
          Item={StyledFile}
          itemProps={{
            path: PgCommon.joinPaths(projectRootPath, fileName),
            name: fileName,
            depth: 0,
            onClick: (ev: MouseEvent<HTMLDivElement>) => {
              const el = ev.currentTarget;
              const path = PgExplorer.getItemPathFromEl(el)!;
              PgExplorer.openFile(path);
            },
            className: PgView.classNames.FILE,
          }}
        />
      ))}
  </>
);

interface RecursiveFolderProps {
  path: string;
}

const RecursiveFolder: FC<RecursiveFolderProps> = ({ path }) => {
  const folderName = useMemo(
    () => PgExplorer.getItemNameFromPath(path),
    [path]
  );
  const depth = useMemo(
    () => PgExplorer.toRelativePath(path).split("/").length - 2,
    [path]
  );

  // Intentionally don't memoize in order to re-render
  const { files, folders } = PgExplorer.getFolderContent(path)!;

  const toggle = useCallback((ev: MouseEvent<HTMLDivElement>) => {
    const el = ev.currentTarget;
    PgExplorer.setSelectedEl(el);
    PgExplorer.setCtxSelectedEl(el);

    if (PgExplorer.getItemTypeFromEl(el)?.folder) {
      PgExplorer.toggleFolder(el);
    } else {
      PgExplorer.openFile(PgExplorer.getItemPathFromEl(el)!);
    }
  }, []);

  // Open the folder on drag over
  const handleDragOver = useCallback(
    (el) => PgExplorer.openFolder(el.firstChild),
    []
  );

  const overStyle = useDndOverStyle();

  return (
    <Dnd.Droppable id={path} onDragOver={handleDragOver} overStyle={overStyle}>
      <Dnd.Draggable
        id={path}
        Item={StyledFolder}
        itemProps={{
          path,
          name: folderName,
          depth,
          onClick: toggle,
          className: PgView.classNames.FOLDER,
        }}
      />

      <FolderInsideWrapper
        className={`${PgView.classNames.FOLDER_INSIDE} ${PgView.classNames.HIDDEN}`}
      >
        {folders
          .sort((a, b) => a.localeCompare(b))
          .map((folderName) => (
            <RecursiveFolder
              key={folderName}
              path={PgCommon.appendSlash(PgCommon.joinPaths(path, folderName))}
            />
          ))}

        {files
          .sort((a, b) => a.localeCompare(b))
          .map((fileName) => (
            <Dnd.Draggable
              key={fileName}
              id={PgCommon.joinPaths(path, fileName)}
              Item={StyledFile}
              itemProps={{
                path: PgCommon.joinPaths(path, fileName),
                name: fileName,
                depth: depth + 1,
                onClick: toggle,
                className: PgView.classNames.FILE,
              }}
            />
          ))}
      </FolderInsideWrapper>
    </Dnd.Droppable>
  );
};

interface FileOrFolderProps {
  path: string;
  name: string;
  depth: number;
}

type FolderProps = FileOrFolderProps & ComponentPropsWithoutRef<"div">;

const Folder = forwardRef<HTMLDivElement, FolderProps>(
  ({ path, name, depth, ...props }, ref) => (
    <div ref={ref} data-path={path} {...props}>
      <PaddingLeft depth={depth} />
      <ShortArrow color="textSecondary" />
      <span>{name}</span>
    </div>
  )
);

type FileProps = FileOrFolderProps & ComponentPropsWithoutRef<"div">;

const File = forwardRef<HTMLDivElement, FileProps>(
  ({ path, name, depth, ...props }, ref) => (
    <div ref={ref} data-path={path} {...props}>
      <PaddingLeft depth={depth} />
      <LangIcon path={path} />
      <span>{name}</span>
    </div>
  )
);

/** Theme-based drag-and-drop style on hover */
const useDndOverStyle = () => {
  const theme = useTheme();
  const overStyle: CSSProperties = useMemo(
    () => ({
      background: theme.colors.default.primary + theme.default.transparency.low,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [theme.name]
  );
  return overStyle;
};

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
`;

const RootWrapper = styled.div`
  ${({ theme }) => css`
  padding: 0.375rem 0;

  & .${PgView.classNames.FOLDER}, & .${PgView.classNames.FILE} {
    display: flex;
    align-items: center;
    padding: 0.25rem 1rem;
    cursor: pointer;
    border: 1px solid transparent;
    font-size: ${theme.font.code.size.small};

    &.${PgView.classNames.SELECTED} {
      background: ${
        theme.colors.default.primary + theme.default.transparency.low
      };
    }

    &.${PgView.classNames.CTX_SELECTED} {
      background: ${
        theme.colors.default.primary + theme.default.transparency.low
      };
      border-color: ${
        theme.colors.default.primary + theme.default.transparency.medium
      };
      border-radius: ${theme.default.borderRadius};
    }

    &:hover {
      background: ${
        theme.colors.default.primary + theme.default.transparency.low
      };
    }
`}
`;

const SectionTopWrapper = styled.div`
  ${({ theme }) => css`
    display: flex;
    align-items: center;
    margin-left: 1rem;
    margin-bottom: 0.25rem;
    color: ${theme.colors.default.textSecondary};

    &:not(:first-child) {
      margin-top: 1rem;
    }

    & > button {
      margin-left: 0.5rem;
    }

    & > button:nth-child(2) {
      margin-left: 0.75rem;
    }
  `}
`;

const SectionHeader = styled.div`
  font-size: ${({ theme }) => theme.font.code.size.large};
`;

const FolderInsideWrapper = styled.div`
  &.${PgView.classNames.HIDDEN} {
    display: none;
  }
`;

const StyledFolder = styled(Folder)`
  ${({ theme }) => css`
    & span {
      color: ${theme.colors.default.primary};
      margin-left: 0.5rem;
    }

    & svg {
      width: 0.875rem;
      height: 0.875rem;
      transition: transform ${theme.default.transition.duration.short}
        ${theme.default.transition.type};
    }

    &.${PgView.classNames.OPEN} svg {
      transform: rotate(90deg);
    }
  `}
`;

const StyledFile = styled(File)`
  & img {
    margin-left: 0.125rem;
  }

  & span {
    color: ${({ theme }) => theme.colors.default.textPrimary};
    margin-left: 0.375rem;
  }
`;

const PaddingLeft = styled.div<{ depth: number }>`
  width: ${({ depth }) => depth}rem;
  height: 100%;
`;

const Filler = styled.div`
  flex: 1;
`;

export default Folders;
