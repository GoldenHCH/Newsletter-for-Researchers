export interface ISeedWriter {
  set(collection: string, id: string, data: object): Promise<void>;
  overwrite(collection: string, id: string, data: object): Promise<void>;
  remove(collection: string, id: string): Promise<void>;
  idsWhere(collection: string, field: string, value: string): Promise<string[]>;
  flush(): Promise<void>;
}
