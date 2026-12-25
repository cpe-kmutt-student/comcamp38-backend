import { Module } from '@nestjs/common';
import { ApplicationModule } from '../application/application.module';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';

@Module({
  imports: [ApplicationModule],
  controllers: [FilesController],
  providers: [FilesService],
})
export class FilesModule {}
