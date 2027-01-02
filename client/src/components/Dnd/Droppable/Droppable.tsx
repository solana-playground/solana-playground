import { CSSProperties, FC, useEffect } from "react";
import { UseDroppableArguments, useDroppable } from "@dnd-kit/core";

type DroppableProps = Pick<UseDroppableArguments, "id" | "disabled"> & {
  overStyle?: CSSProperties;
  onDragOver?: (ref: HTMLElement) => void;
};

const Droppable: FC<DroppableProps> = ({
  overStyle,
  onDragOver,
  children,
  ...droppableArgs
}) => {
  const { isOver, node, setNodeRef } = useDroppable(droppableArgs);

  useEffect(() => {
    if (isOver && node.current) onDragOver?.(node.current);
  }, [isOver, node, onDragOver]);

  return (
    <div ref={setNodeRef} style={isOver ? overStyle : undefined}>
      {children}
    </div>
  );
};

export default Droppable;
