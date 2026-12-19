import * as path from 'path'
import { Duration, RemovalPolicy, Stack, StackProps, CfnOutput } from 'aws-cdk-lib'
import { Construct } from 'constructs'
import * as apigw from 'aws-cdk-lib/aws-apigateway'
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb'
import * as ecr from 'aws-cdk-lib/aws-ecr'
import * as lambda from 'aws-cdk-lib/aws-lambda'
import * as location from 'aws-cdk-lib/aws-location'
import * as logs from 'aws-cdk-lib/aws-logs'
import * as s3 from 'aws-cdk-lib/aws-s3'
import * as amplify from 'aws-cdk-lib/aws-amplify'

export class DhoopDryStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props)
    const cache = new s3.Bucket(this, 'CacheBucket', { blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true, encryption: s3.BucketEncryption.S3_MANAGED, versioned: true,
      removalPolicy: RemovalPolicy.RETAIN })
    const terrain = new s3.Bucket(this, 'TerrainBucket', { blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true, encryption: s3.BucketEncryption.S3_MANAGED, versioned: true,
      removalPolicy: RemovalPolicy.RETAIN })
    const jobs = new dynamodb.Table(this, 'JobsTable', { partitionKey: { name: 'job_id', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST, timeToLiveAttribute: 'expires_at',
      pointInTimeRecovery: true, removalPolicy: RemovalPolicy.RETAIN })
    new ecr.Repository(this, 'ScientificImages', { imageScanOnPush: true, removalPolicy: RemovalPolicy.RETAIN })
    const places = new location.CfnPlaceIndex(this, 'PlaceIndex', { indexName: 'dhoopdry-places', dataSource: 'Here' })
    const fn = new lambda.DockerImageFunction(this, 'ApiFunction', { code: lambda.DockerImageCode.fromImageAsset(path.join(__dirname, '../../backend')),
      memorySize: 1024, timeout: Duration.seconds(30), architecture: lambda.Architecture.X86_64,
      environment: { APP_ENV: 'production', S3_CACHE_BUCKET: cache.bucketName, S3_TERRAIN_BUCKET: terrain.bucketName,
        DYNAMODB_JOBS_TABLE: jobs.tableName, AMAZON_LOCATION_PLACE_INDEX: places.indexName, DEV_FIXTURE_MODE: 'false' },
      logRetention: logs.RetentionDays.ONE_WEEK })
    cache.grantReadWrite(fn)
    terrain.grantRead(fn)
    jobs.grantReadWriteData(fn)
    const api = new apigw.LambdaRestApi(this, 'Api', { handler: fn, proxy: true, deployOptions: { tracingEnabled: true, metricsEnabled: true } })
    const frontend = new amplify.CfnApp(this, 'Frontend', { name: 'DhoopDry', platform: 'WEB' })
    new CfnOutput(this, 'ApiUrl', { value: api.url })
    new CfnOutput(this, 'AmplifyAppId', { value: frontend.attrAppId })
    new CfnOutput(this, 'CacheBucketName', { value: cache.bucketName })
  }
}
