import { LocalDisk, S3Disk, type StorageModuleOptions } from '@nestjs/storage';

// ไม่มี S3_ENDPOINT = เครื่อง dev เก็บไฟล์ใน var/storage แทน RustFS
export function storageOptions(): StorageModuleOptions {
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY, NODE_ENV } =
    process.env;
  if (!S3_ENDPOINT) {
    if (NODE_ENV === 'production') throw new Error('ต้องใส่ S3_ENDPOINT');
    return { disks: { files: new LocalDisk({ root: 'var/storage' }) } };
  }
  if (!S3_BUCKET || !S3_ACCESS_KEY || !S3_SECRET_KEY) {
    throw new Error(
      'ใส่ S3_ENDPOINT แล้วต้องใส่ S3_BUCKET, S3_ACCESS_KEY และ S3_SECRET_KEY ด้วย',
    );
  }
  return {
    disks: {
      files: new S3Disk({
        endpoint: S3_ENDPOINT,
        bucket: S3_BUCKET,
        region: 'us-east-1',
        forcePathStyle: true,
        credentials: {
          accessKeyId: S3_ACCESS_KEY,
          secretAccessKey: S3_SECRET_KEY,
        },
        timeout: '10s',
      }),
    },
  };
}
