import type { Edge, Node } from 'reactflow';
import { applyGovernanceMappings, protocolCode, workflowEndpoint } from './governanceGraph';

const input: Node = { id: 'source', position: { x: 0, y: 0 }, data: {
  nodeType: 'source', meta: { outputSchema: [{ name: 'unit_code', type: 'STRING' }] },
} };
const output: Node = { id: 'sink', position: { x: 200, y: 100 }, data: { nodeType: 'sink' } };
const direct: Edge = { id: 'direct', source: 'source', target: 'sink' };
const mappings = [{ sourceField: 'unit_code', targetField: 'dept_code', enabled: true }];

describe('governance task field application', () => {
  it('inserts a connected field mapper with a matching sink schema and updates it on reapplication', () => {
    const initial = { nodes: [input, output], edges: [direct] };
    const updated = applyGovernanceMappings(initial, mappings);
    const mapper = updated.nodes.find((node) => node.data.componentType === 'FIELDMAPPER')!;
    expect(updated.edges.map(({ source, target }) => [source, target])).toEqual([
      ['source', mapper.id], [mapper.id, 'sink'],
    ]);
    expect(mapper.data.config.mappings[0]).toMatchObject(mappings[0]);
    expect(mapper.data.config).toMatchObject({ pluginInput: 'source', pluginOutput: mapper.id });
    expect(updated.nodes.find((node) => node.id === 'source')?.data.config.pluginOutput).toBe('source');
    expect(updated.nodes.find((node) => node.id === 'sink')?.data.config.pluginInput).toBe(mapper.id);
    expect(updated.nodes.find((node) => node.id === 'sink')?.data.meta.inputSchema[0].name).toBe('dept_code');
    expect(applyGovernanceMappings(updated, mappings).nodes).toHaveLength(3);
    expect(initial.nodes).toHaveLength(2);
  });

  it('rejects stale fields and keeps CDC and S3 protocol codes distinct from their data source types', () => {
    expect(() => applyGovernanceMappings({ nodes: [input, output], edges: [direct] }, [
      { sourceField: 'org_id', targetField: 'dept_code' },
    ])).toThrow('org_id');
    expect(protocolCode({ dbType: 'MYSQL', connectorType: 'MySQL-CDC' })).toBe('MYSQL-CDC');
    expect(protocolCode({ dbType: 'MINIO', connectorType: 'S3File' })).toBe('S3');
    expect(protocolCode('MINIO')).toBe('S3');
  });

  it('uses the saved canvas endpoints when the wizard summary is absent', () => {
    const source = { ...input, data: { ...input.data, config: { dbType: 'MYSQL', pluginName: 'MySQL-CDC' } } };
    const target = { ...output, data: { ...output.data, dbType: 'MYSQL', pluginName: 'Jdbc' } };
    expect(protocolCode(workflowEndpoint([source, target], 'source'))).toBe('MYSQL-CDC');
    expect(protocolCode(workflowEndpoint([source, target], 'sink'))).toBe('MYSQL');
  });
});
