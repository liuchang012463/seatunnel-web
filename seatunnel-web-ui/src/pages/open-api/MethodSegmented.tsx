import { Segmented } from "antd";
import { ArrowDownToLine, ArrowUpFromLine, PencilLine, Trash2, Waypoints } from "lucide-react";
import type { HttpMethod } from "./openapi-parser";

export type FilterMethod = "ALL" | HttpMethod;

const methodIcons = {
  ALL: Waypoints,
  GET: ArrowDownToLine,
  POST: ArrowUpFromLine,
  PUT: PencilLine,
  PATCH: PencilLine,
  DELETE: Trash2,
};

export default function MethodSegmented({ method, setMethod, methodOptions }: {
  method: FilterMethod;
  setMethod: (value: FilterMethod) => void;
  methodOptions: FilterMethod[];
}) {
  return (
    <Segmented
      value={method}
      onChange={setMethod}
      aria-label="请求方式"
      className="method-segmented"
      options={methodOptions.map((value) => {
        const Icon = methodIcons[value as keyof typeof methodIcons];
        return {
          value,
          label: (
            <div className="method-option">
              {Icon && <Icon size={14} />}
              <span className="method-option__title">{value === "ALL" ? "全部" : value}</span>
            </div>
          ),
        };
      })}
    />
  );
}
